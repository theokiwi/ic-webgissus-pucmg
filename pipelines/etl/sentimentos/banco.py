"""Leitura do gazetteer e gravação no schema `sentimentos` (infra/db/003_sentimentos.sql)."""

from __future__ import annotations

import time
from datetime import datetime
from pathlib import Path

import psycopg
from psycopg.types.json import Jsonb

from etl.sentimentos.processamento import RETENCAO, Registro
from etl.sentimentos.sentimento import POLOS
from etl.sentimentos.vinculo import Gazetteer, Municipio, Unidade

SCHEMA_SQL = Path(__file__).resolve().parents[3] / "infra" / "db" / "003_sentimentos.sql"
FUSO = "America/Sao_Paulo"


def conectar(url: str, tentativas: int = 6, espera_s: float = 20, dormir=time.sleep) -> psycopg.Connection:
    """Conecta ao banco, insistindo por ~2 min: o Postgres gerenciado some por instantes ao reiniciar, e a
    coleta só roda uma vez por dia."""
    for n in range(1, tentativas + 1):
        try:
            return psycopg.connect(url, connect_timeout=10)
        except psycopg.OperationalError:
            if n == tentativas:
                raise
            print(f"banco indisponível (tentativa {n} de {tentativas}); nova tentativa em {espera_s:.0f} s", flush=True)
            dormir(espera_s)
    raise ValueError("tentativas deve ser >= 1")


def aplicar_schema(con: psycopg.Connection) -> None:
    con.execute(SCHEMA_SQL.read_text(encoding="utf-8"))


def carregar_gazetteer(con: psycopg.Connection, ambiguos: set[str]) -> Gazetteer:
    municipios = [
        Municipio(cd=cd, nome=nome, lon=x, lat=y, ambiguo=cd in ambiguos)
        for cd, nome, x, y in con.execute(
            "SELECT cd, nome, ST_X(p), ST_Y(p) FROM (SELECT cd, nome, ST_PointOnSurface(geom) p FROM municipio) m")
    ]
    unidades = [
        Unidade(cnes=c, nome=n, cd_municipio=m, lon=x, lat=y)
        for c, n, m, x, y in con.execute(
            "SELECT cnes, nome, cd_municipio, ST_X(geom), ST_Y(geom) FROM estabelecimento")
    ]

    def municipio_do_ponto(lon: float, lat: float) -> str | None:
        r = con.execute("SELECT cd FROM municipio WHERE ST_Contains(geom, ST_SetSRID(ST_MakePoint(%s, %s), 4326))",
                        (lon, lat)).fetchone()
        return r[0] if r else None

    return Gazetteer(municipios, unidades, municipio_do_ponto)


def municipios_populosos(con: psycopg.Connection, n: int = 20) -> list[str]:
    return [r[0] for r in con.execute(
        "SELECT nome FROM municipio WHERE populacao IS NOT NULL ORDER BY populacao DESC LIMIT %s", (n,))]


def ultima_coleta(con: psycopg.Connection, rede: str) -> datetime | None:
    r = con.execute("SELECT max(iniciada_em) FROM sentimentos.coleta WHERE rede = %s AND ok", (rede,)).fetchone()
    return r[0] if r else None


_COLS_TMP = ("rede", "id_externo", "url", "autor", "texto", "criado_em", "termos", "categorias",
             "polaridade", "classe", "emocoes", "tipo_posicao", "cd_municipio", "cnes", "lon", "lat", "polos")


def gravar(con: psycopg.Connection, registros: list[Registro]) -> int:
    """Insere os posts novos e soma só esses nos agregados do dia. Devolve quantos eram novos."""
    if not registros:
        return 0
    unicos = {(r.post.rede, r.post.id_externo): r for r in registros}
    con.execute("""CREATE TEMP TABLE tmp_post (
        rede text, id_externo text, url text, autor text, texto text, criado_em timestamptz,
        termos text[], categorias text[], polaridade real, classe text, emocoes jsonb,
        tipo_posicao text, cd_municipio char(7), cnes char(7), lon float8, lat float8, polos text[]
      ) ON COMMIT DROP""")
    with con.cursor() as cur, cur.copy(f"COPY tmp_post ({', '.join(_COLS_TMP)}) FROM STDIN") as cp:
        for r in unicos.values():
            p, v = r.post, r.vinculo
            cp.write_row((p.rede, p.id_externo, p.url, p.autor, p.texto, p.criado_em, r.termos, r.categorias,
                          r.polaridade, r.classe, Jsonb(r.emocoes) if r.emocoes is not None else None,
                          v.tipo, v.cd_municipio, v.cnes, v.lon, v.lat, r.polos))
    polos = ", ".join(f"count(*) FILTER (WHERE '{p}' = ANY(t.polos))" for p in POLOS)
    soma_polos = ", ".join(f"{p} = a.{p} + excluded.{p}" for p in POLOS)
    (novos,) = con.execute(f"""
      WITH novos AS (
        INSERT INTO sentimentos.post (rede, id_externo, url, autor, texto, criado_em, termos, categorias,
                                      polaridade, classe, emocoes, tipo_posicao, cd_municipio, cnes, geom)
        SELECT rede, id_externo, url, autor, texto, criado_em, termos, categorias, polaridade, classe, emocoes,
               tipo_posicao, cd_municipio, cnes, ST_SetSRID(ST_MakePoint(lon, lat), 4326)
        FROM tmp_post
        ON CONFLICT (rede, id_externo) DO NOTHING
        RETURNING rede, id_externo
      ), agregado AS (
        INSERT INTO sentimentos.agregado_dia AS a (dia, cd_municipio, cnes, rede, n, n_positivo, n_neutro, n_negativo,
                                                   soma_polaridade, {", ".join(POLOS)})
        SELECT (t.criado_em AT TIME ZONE '{FUSO}')::date, t.cd_municipio, t.cnes, t.rede, count(*),
               count(*) FILTER (WHERE t.classe = 'positivo'), count(*) FILTER (WHERE t.classe = 'neutro'),
               count(*) FILTER (WHERE t.classe = 'negativo'), sum(t.polaridade), {polos}
        FROM tmp_post t JOIN novos USING (rede, id_externo)
        GROUP BY 1, 2, 3, 4
        ON CONFLICT ON CONSTRAINT agregado_dia_chave DO UPDATE SET
          n = a.n + excluded.n, n_positivo = a.n_positivo + excluded.n_positivo,
          n_neutro = a.n_neutro + excluded.n_neutro, n_negativo = a.n_negativo + excluded.n_negativo,
          soma_polaridade = a.soma_polaridade + excluded.soma_polaridade, {soma_polos}
        RETURNING 1
      )
      SELECT count(*) FROM novos""").fetchone()
    return int(novos)


def expurgar(con: psycopg.Connection, agora: datetime) -> int:
    """Apaga texto, link e autor dos posts com mais de 7 dias. Os agregados ficam."""
    return con.execute("DELETE FROM sentimentos.post WHERE criado_em < %s", (agora - RETENCAO,)).rowcount


def registrar_coleta(con: psycopg.Connection, rede: str, iniciada_em: datetime, desde: datetime, ok: bool,
                     contagem: dict[str, int], detalhes: dict) -> None:
    con.execute("""INSERT INTO sentimentos.coleta (rede, iniciada_em, desde, ok, lidos, novos, sem_vinculo,
                                                   fora_janela, outro_idioma, detalhes)
                   VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)""",
                (rede, iniciada_em, desde, ok, contagem.get("lidos", 0), contagem.get("novos", 0),
                 contagem.get("sem_vinculo", 0), contagem.get("fora_janela", 0), contagem.get("outro_idioma", 0),
                 Jsonb({**detalhes, "sem_relevancia": contagem.get("sem_relevancia", 0)})))
