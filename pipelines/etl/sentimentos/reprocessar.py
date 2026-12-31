"""Reaplica as regras atuais aos posts guardados (até 7 dias) e corrige os agregados. Só grava com --aplicar.

Uso: pipelines/run.sh etl/sentimentos/reprocessar.py [--aplicar]

Revisão de 2026-12-31 (ADR 0012): relevância no próprio texto, nomes genéricos de unidade e léxico de saúde.
Para cada post ainda relevante:
- sem trecho relevante: sai do mapa (`relevante = false`);
- vínculo pelo próprio texto. Se ele mudou, o post vai para o novo lugar. Se o texto sozinho não tem vínculo,
  o post pode ser um comentário que herdou o do vídeo (o vídeo não é guardado): mantém o antigo, a não ser que
  o antigo seja uma unidade de nome genérico sem o município citado, que é o erro corrigido; aí sai do mapa;
- polaridade, classe e emoções recalculadas sobre o trecho.
Os agregados perdem a contribuição antiga e ganham a nova, na mesma transação. Dados já anonimizados
(posts com mais de 7 dias) não podem ser revistos.
"""

from __future__ import annotations

import argparse
import os
import sys
from collections import Counter
from pathlib import Path

import psycopg
from psycopg.types.json import Jsonb

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from etl.sentimentos.banco import FUSO, POLOS, aplicar_schema, carregar_gazetteer  # noqa: E402
from etl.sentimentos.processamento import municipios_ambiguos  # noqa: E402
from etl.sentimentos.relevancia import trecho_relevante  # noqa: E402
from etl.sentimentos.sentimento import classe, emocoes, polaridade, polos_presentes  # noqa: E402
from etl.sentimentos.texto import encontrar, tokens  # noqa: E402
from etl.sentimentos.vinculo import nome_generico, vincular  # noqa: E402

_CONTAGENS = ["n", "n_positivo", "n_neutro", "n_negativo", *POLOS]


def _valores(cls: str, emo: dict | None) -> list[int]:
    polos = polos_presentes(emo)
    return [1, *(int(cls == c) for c in ("positivo", "neutro", "negativo")), *(int(p in polos) for p in POLOS)]


def _tirar(con, dia, cd, cnes, rede, cls, pol, emo) -> None:
    ajuste = ", ".join(f"{c} = {c} - %s" for c in _CONTAGENS)
    r = con.execute(f"""
        UPDATE sentimentos.agregado_dia SET {ajuste}, soma_polaridade = soma_polaridade - %s
        WHERE dia = %s AND cd_municipio = %s AND cnes IS NOT DISTINCT FROM %s AND rede = %s
        RETURNING {', '.join(_CONTAGENS)}""", (*_valores(cls, emo), pol, dia, cd, cnes, rede)).fetchone()
    if not r or min(r) < 0 or sum(r[1:4]) != r[0]:
        raise ValueError(f"Agregado inconsistente em {dia} {cd} {cnes} {rede}. Nada foi gravado.")


def _somar(con, dia, cd, cnes, rede, cls, pol, emo) -> None:
    v = _valores(cls, emo)
    soma = ", ".join(f"{c} = a.{c} + excluded.{c}" for c in _CONTAGENS)
    con.execute(f"""
        INSERT INTO sentimentos.agregado_dia AS a (dia, cd_municipio, cnes, rede, {', '.join(_CONTAGENS)},
                                                   soma_polaridade)
        VALUES (%s, %s, %s, %s, {', '.join(['%s'] * len(_CONTAGENS))}, %s)
        ON CONFLICT ON CONSTRAINT agregado_dia_chave DO UPDATE SET {soma},
          soma_polaridade = a.soma_polaridade + excluded.soma_polaridade""", (dia, cd, cnes, rede, *v, pol))


def reprocessar(con: psycopg.Connection, aplicar: bool) -> Counter:
    if aplicar:
        aplicar_schema(con)
    gaz = carregar_gazetteer(con, municipios_ambiguos())
    nomes = dict(con.execute("SELECT cnes, nome FROM estabelecimento").fetchall())
    linhas = con.execute(f"""
        SELECT rede, id_externo, texto, tipo_posicao, cd_municipio, cnes, classe, polaridade, emocoes,
               (criado_em AT TIME ZONE '{FUSO}')::date, ST_X(geom), ST_Y(geom)
        FROM sentimentos.post WHERE relevante ORDER BY rede, id_externo {"FOR UPDATE" if aplicar else ""}""").fetchall()
    conta: Counter = Counter(analisados=len(linhas))
    for rede, ide, texto, tipo, cd, cnes, cls, pol, emo, dia, lon, lat in linhas:
        chave = (rede, ide)
        trecho = trecho_relevante(texto)
        v = vincular(tokens(texto), gaz)
        if v is None:
            citado = {m.cd for _, _, m in encontrar(tokens(texto), gaz.mun_por_chave)}
            generico_sem_cidade = tipo == "unidade" and nome_generico(nomes.get(cnes, "")) and cd not in citado
            if generico_sem_cidade:
                trecho = ""
        mudou_lugar = v is not None and tipo != "exata" and (v.tipo, v.cd_municipio, v.cnes) != (tipo, cd, cnes)
        if not trecho:
            conta["fora_do_mapa"] += 1
            if aplicar:
                _tirar(con, dia, cd, cnes, rede, cls, pol, emo)
                con.execute("UPDATE sentimentos.post SET relevante = false WHERE rede = %s AND id_externo = %s", chave)
            continue
        novo_pol = polaridade(trecho)
        novo_cls = classe(novo_pol)
        novo_emo = emocoes(trecho)
        if novo_emo is None:
            novo_emo = emo   # sem o NRC aqui, as emoções ficam como estavam
        mudou_sentimento = (novo_cls, round(novo_pol, 3)) != (cls, round(pol, 3)) or novo_emo != emo
        if not (mudou_lugar or mudou_sentimento):
            continue
        conta["mudou_lugar"] += mudou_lugar
        conta["mudou_classe"] += novo_cls != cls
        conta[f"{cls}->{novo_cls}"] += novo_cls != cls
        if not aplicar:
            continue
        _tirar(con, dia, cd, cnes, rede, cls, pol, emo)
        destino = (v.tipo, v.cd_municipio, v.cnes, v.lon, v.lat) if mudou_lugar else (tipo, cd, cnes, lon, lat)
        _somar(con, dia, destino[1], destino[2], rede, novo_cls, novo_pol, novo_emo)
        con.execute("""
            UPDATE sentimentos.post SET polaridade = %s, classe = %s, emocoes = %s, tipo_posicao = %s,
                   cd_municipio = %s, cnes = %s, geom = ST_SetSRID(ST_MakePoint(%s, %s), 4326)
            WHERE rede = %s AND id_externo = %s""",
                    (novo_pol, novo_cls, Jsonb(novo_emo) if novo_emo is not None else None, *destino, *chave))
    return conta


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--aplicar", action="store_true")
    args = parser.parse_args()
    with psycopg.connect(os.environ["DATABASE_URL"]) as conexao:
        resultado = reprocessar(conexao, args.aplicar)
        print(dict(resultado), "aplicar:", args.aplicar)
        if not args.aplicar:
            conexao.rollback()
