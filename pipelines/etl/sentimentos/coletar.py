"""Coleta diária do mapa de sentimentos (ADR 0012).

Uso: pipelines/run.sh etl/sentimentos/coletar.py [--redes youtube,mastodon] [--simular]

Para cada rede com credencial: busca os termos de serviço desde a última coleta bem-sucedida (no máximo
7 dias atrás), liga cada post a MG (vínculo P2), calcula o sentimento, grava os posts novos e soma esses
nos agregados. No fim, apaga os posts com mais de 7 dias. Uma rede que falha não impede as outras;
o código de saída é 1 se alguma falhou.

Variáveis: DATABASE_URL, YOUTUBE_API_KEY, BLUESKY_HANDLE, BLUESKY_APP_PASSWORD, MASTODON_INSTANCIA,
MASTODON_TOKEN, REDDIT_CLIENT_ID, REDDIT_CLIENT_SECRET.
`--simular` coleta e processa, mas não grava nada: mostra contagens e exemplos.
"""

from __future__ import annotations

import argparse
import os
import sys
import traceback
from collections import Counter
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

import httpx  # noqa: E402
import psycopg  # noqa: E402

from etl.sentimentos import banco  # noqa: E402
from etl.sentimentos.coletores import bluesky, mastodon, reddit, youtube  # noqa: E402
from etl.sentimentos.modelos import REDES, USER_AGENT  # noqa: E402
from etl.sentimentos.processamento import RETENCAO, Registro, municipios_ambiguos, processar  # noqa: E402
from etl.sentimentos.termos import termos_de_busca  # noqa: E402

DATABASE_URL = os.environ.get("DATABASE_URL", "postgres://webgissus:webgissus_dev@127.0.0.1:5432/webgissus")
MARGEM = timedelta(hours=1)   # sobreposição entre coletas; a deduplicação evita contar duas vezes


def log(msg: str) -> None:
    print(f"[{datetime.now():%H:%M:%S}] {msg}", flush=True)


def credenciais(rede: str) -> dict[str, str] | None:
    env = os.environ.get
    nomes = {
        "youtube": ("YOUTUBE_API_KEY",),
        "bluesky": ("BLUESKY_HANDLE", "BLUESKY_APP_PASSWORD"),
        "mastodon": (),   # sem token ainda lê as hashtags públicas
        "reddit": ("REDDIT_CLIENT_ID", "REDDIT_CLIENT_SECRET"),
    }[rede]
    if any(not env(n) for n in nomes):
        return None
    return {n: env(n, "") for n in nomes} | {
        "MASTODON_INSTANCIA": env("MASTODON_INSTANCIA", ""), "MASTODON_TOKEN": env("MASTODON_TOKEN", "")}


def posts_da_rede(rede: str, cli: httpx.Client, cred: dict[str, str], desde: datetime,
                  populosos: list[str], detalhes: dict, max_youtube: int):
    termos = termos_de_busca()
    if rede == "youtube":
        consultas = youtube.consultas_do_dia(date.today(), termos, populosos, max_youtube)
        detalhes["consultas"] = len(consultas)
        return youtube.coletar(cli, consultas, desde, cred["YOUTUBE_API_KEY"], detalhes)
    if rede == "bluesky":
        return bluesky.coletar(cli, termos, desde, cred["BLUESKY_HANDLE"], cred["BLUESKY_APP_PASSWORD"])
    if rede == "mastodon":
        detalhes["instancias_com_falha"] = []
        detalhes["termos_com_falha"] = []
        return mastodon.coletar(cli, termos, desde, cred["MASTODON_INSTANCIA"] or None, cred["MASTODON_TOKEN"] or None,
                                detalhes["instancias_com_falha"], detalhes["termos_com_falha"])
    return reddit.coletar(cli, termos, desde, cred["REDDIT_CLIENT_ID"], cred["REDDIT_CLIENT_SECRET"])


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--redes", default=",".join(REDES))
    ap.add_argument("--simular", action="store_true")
    ap.add_argument("--max-consultas-youtube", type=int, default=youtube.BUSCAS_POR_DIA,
                    help="limite de search.list no dia (cota gratuita: 100)")
    args = ap.parse_args()
    redes = [r.strip() for r in args.redes.split(",") if r.strip()]
    if invalidas := set(redes) - set(REDES):
        sys.exit(f"redes desconhecidas: {sorted(invalidas)}")

    falhou = False
    with psycopg.connect(DATABASE_URL) as con, httpx.Client(timeout=30, headers={"User-Agent": USER_AGENT}) as cli:
        banco.aplicar_schema(con)
        con.commit()
        gaz = banco.carregar_gazetteer(con, municipios_ambiguos())
        populosos = banco.municipios_populosos(con)
        log(f"gazetteer: {len(gaz.municipios)} municípios, {len(gaz.uni_por_chave)} nomes de unidade")

        for rede in redes:
            agora = datetime.now(timezone.utc)
            ultima = banco.ultima_coleta(con, rede)
            desde = max(agora - RETENCAO, (ultima - MARGEM) if ultima else agora - RETENCAO)
            cred = credenciais(rede)
            if cred is None:
                log(f"{rede}: sem credencial, pulada")
                if not args.simular:
                    banco.registrar_coleta(con, rede, agora, desde, False, {}, {"pulada": "sem credencial"})
                    con.commit()
                continue
            cont: Counter[str] = Counter()
            detalhes: dict = {}
            registros: list[Registro] = []
            try:
                for post in posts_da_rede(rede, cli, cred, desde, populosos, detalhes, args.max_consultas_youtube):
                    cont["lidos"] += 1
                    r = processar(post, gaz, agora)
                    if isinstance(r, str):
                        cont[r] += 1
                    else:
                        registros.append(r)
                if args.simular:
                    _mostrar(rede, cont, registros)
                    continue
                cont["novos"] = banco.gravar(con, registros)
                # Coleta parcial: os posts lidos ficam, mas ela não conta como concluída. Assim a próxima execução
                # volta ao mesmo `desde` e recupera os termos que faltaram (posts repetidos não somam de novo).
                parcial = bool(detalhes.get("termos_com_falha"))
                banco.registrar_coleta(con, rede, agora, desde, not parcial, cont, detalhes)
                con.commit()
                log(f"{rede}: {dict(cont)}" + (f" | parcial, sem {detalhes['termos_com_falha']}" if parcial else ""))
            except Exception as e:  # uma rede não derruba as outras
                con.rollback()
                falhou = True
                log(f"{rede}: ERRO {e!r}")
                traceback.print_exc()
                if not args.simular:
                    banco.registrar_coleta(con, rede, agora, desde, False, cont,
                                           detalhes | {"erro": repr(e)[:500]})
                    con.commit()

        if not args.simular:
            apagados = banco.expurgar(con, datetime.now(timezone.utc))
            con.commit()
            log(f"expurgo: {apagados} posts com mais de {RETENCAO.days} dias apagados")
    return 1 if falhou else 0


def _mostrar(rede: str, cont: Counter, registros: list[Registro]) -> None:
    log(f"{rede} (simulação): {dict(cont)} | vinculados: {len(registros)}")
    tipos = Counter(r.vinculo.tipo for r in registros)
    classes = Counter(r.classe for r in registros)
    log(f"  posição: {dict(tipos)} | classe: {dict(classes)}")
    for r in registros[:8]:
        texto = " ".join(r.post.texto.split())[:140]
        log(f"  [{r.vinculo.tipo} {r.vinculo.cd_municipio} {r.vinculo.cnes or ''}] {r.classe} {r.polaridade:+.2f} "
            f"{r.termos} :: {texto}")


if __name__ == "__main__":
    sys.exit(main())
