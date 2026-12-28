"""Carga da caminhabilidade (ADR 0014): setores + Entorno do Censo 2022 e vias/pontos de pedestre do OSM -> PostGIS.

Uso: pipelines/run.sh etl/caminhabilidade.py           (DATABASE_URL opcional)

Entradas (não versionadas):
  data/raw/ibge/MG_setores_CD2022.zip                     malha de setores (já usada pela carga do CNES)
  data/raw/ibge/Agregados_por_setores_entorno_faces_BR.zip faces de quadra (baixado aqui se faltar)
  data/interim/osm/mg.osm.pbf                             recorte MG + 30 km do Valhalla (pnpm rotas:preparar)
Saída: tabelas de infra/db/004_caminhabilidade.sql e docs/qualidade/caminhabilidade.md.

Independe da competência do CNES: rodar de novo quando o Censo ou o recorte OSM mudarem.
"""

from __future__ import annotations

import csv
import io
import json
import os
import struct
import subprocess
import sys
import zipfile
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import geopandas as gpd  # noqa: E402
import osmium  # noqa: E402
import psycopg  # noqa: E402
import shapely  # noqa: E402

from etl import baixar  # noqa: E402
from etl.caminhabilidade_regras import (  # noqa: E402
    COLUNAS_FACES, LinhaFacesInvalida, classificar_calcada, classificar_guia, classificar_iluminacao,
    classificar_lisura, classificar_piso_tatil, classificar_superficie, classificar_travessia, faces_de_linha,
    nome_via, ponto_entra, via_entra, via_tem_atributo,
)
from etl.transformacoes import para_multipolygon  # noqa: E402

DATABASE_URL = os.environ.get("DATABASE_URL", "postgres://webgissus:webgissus_dev@127.0.0.1:5432/webgissus")
RAW = Path("data/raw")
INTERIM = Path("data/interim/osm")
SCHEMA = Path("infra/db/004_caminhabilidade.sql")
DOC = Path("docs/qualidade/caminhabilidade.md")

SETORES_ZIP = RAW / "ibge" / "MG_setores_CD2022.zip"
FACES_ZIP = RAW / "ibge" / baixar.ENTORNO_FACES_ARQ
MG_PBF = INTERIM / "mg.osm.pbf"
PEDESTRE_PBF = INTERIM / "pedestre.osm.pbf"

# Verificações que derrubam a carga (contagens medidas em 2026-12; margem para atualizações do OSM).
MINIMO = {"setores": 50_000, "setores_com_entorno": 38_000, "vias": 500_000}
MAX_FACES_SEM_SETOR = 0.01  # fração das linhas de MG do Entorno sem par na malha


class CargaInvalida(Exception):
    pass


def log(msg: str) -> None:
    print(f"[{datetime.now():%H:%M:%S}] {msg}", flush=True)


def ewkb(hex_wkb: str) -> str:
    """WKB (hex, little-endian, do osmium) -> EWKB com SRID 4326, aceito pelo COPY numa coluna geometry."""
    if not hex_wkb.startswith("01"):
        raise ValueError("WKB big-endian inesperado")
    tipo = struct.unpack("<I", bytes.fromhex(hex_wkb[2:10]))[0] | 0x20000000
    return "01" + struct.pack("<I", tipo).hex() + struct.pack("<I", 4326).hex() + hex_wkb[10:]


# ---------------------------------------------------------------- setores e Entorno
def ler_setores() -> gpd.GeoDataFrame:
    g = gpd.read_file(f"zip://{SETORES_ZIP}", columns=["CD_SETOR", "CD_MUN"]).to_crs(4326)
    g["geometry"] = [para_multipolygon(shapely.make_valid(x) if not x.is_valid else x) for x in g.geometry]
    return g.rename(columns={"CD_SETOR": "cd_setor", "CD_MUN": "cd_mun"})


def ler_faces(setores_validos: set[str]) -> tuple[list[tuple], dict]:
    linhas, invalidas, sem_setor = [], [], 0
    with zipfile.ZipFile(FACES_ZIP) as z:
        nome = next(n for n in z.namelist() if n.lower().endswith(".csv"))
        with z.open(nome) as bruto:
            for row in csv.DictReader(io.TextIOWrapper(bruto, encoding="utf-8", newline=""), delimiter=";"):
                if not (row.get("COD_SETOR_M22FINAL") or "").startswith("31"):
                    continue
                try:
                    cd, v = faces_de_linha(row)
                except LinhaFacesInvalida as e:
                    invalidas.append(str(e))
                    continue
                if cd not in setores_validos:
                    sem_setor += 1
                    continue
                linhas.append((cd, *(v[c] for c in COLUNAS_FACES.values())))
    total_mg = len(linhas) + len(invalidas) + sem_setor
    return linhas, {"linhas_mg": total_mg, "carregadas": len(linhas), "invalidas": len(invalidas),
                    "exemplos_invalidas": invalidas[:5], "sem_setor_na_malha": sem_setor}


# ---------------------------------------------------------------- OSM
def filtrar_osm() -> None:
    """Só vias e pontos de pedestre (o recorte inteiro não cabe no índice de nós em memória)."""
    if PEDESTRE_PBF.exists() and PEDESTRE_PBF.stat().st_mtime > MG_PBF.stat().st_mtime:
        log(f"recorte de pedestre já existe: {PEDESTRE_PBF}")
        return
    log("osmium tags-filter (vias e pontos de pedestre)")
    subprocess.run(["osmium", "tags-filter", str(MG_PBF), "w/highway", "n/highway=crossing", "n/crossing",
                    "n/kerb", "n/tactile_paving", "-o", str(PEDESTRE_PBF), "--overwrite"], check=True)


def ler_osm(cur: psycopg.Cursor) -> dict:
    """Lê o recorte de pedestre e grava via_pedestre e ponto_pedestre por COPY, em fluxo."""
    fab = osmium.geom.WKBFactory()
    cont: Counter = Counter()
    classes: dict[str, Counter] = {k: Counter() for k in ("calcada", "superficie", "iluminacao", "lisura",
                                                          "travessia", "guia", "piso_tatil")}
    # As localizações de todos os nós são guardadas antes do filtro; o Python só vê objetos com tags.
    proc = (osmium.FileProcessor(str(PEDESTRE_PBF)).with_locations("sparse_mem_array")
            .with_filter(osmium.filter.EmptyTagFilter()))
    with cur.copy("COPY via_pedestre (way_id, highway, nome, calcada, superficie, iluminacao, lisura, escada, geom) "
                  "FROM STDIN") as cv:
        pontos: list[tuple] = []
        for o in proc:
            if o.is_node():
                if not o.tags or not ponto_entra(o.tags):
                    continue
                tags = {t.k: t.v for t in o.tags}
                tr, gu, pt = classificar_travessia(tags), classificar_guia(tags), classificar_piso_tatil(tags)
                if tr is None and gu is None and pt is None:
                    cont["pontos_sem_classe"] += 1
                    continue
                pontos.append((o.id, tr, gu, pt, ewkb(fab.create_point(o))))
                classes["travessia"][tr] += 1
                classes["guia"][gu] += 1
                classes["piso_tatil"][pt] += 1
            elif o.is_way():
                tags = {t.k: t.v for t in o.tags}
                if not via_entra(tags):
                    cont["vias_fora"] += 1
                    continue
                try:
                    geom = ewkb(fab.create_linestring(o))
                except (RuntimeError, osmium.InvalidLocationError):
                    cont["vias_sem_geometria"] += 1
                    continue
                c = (classificar_calcada(tags), classificar_superficie(tags), classificar_iluminacao(tags),
                     classificar_lisura(tags))
                hw = tags["highway"].strip().lower()
                # As classes contam todas as vias (o relatório mostra a falta de tag); só as com atributo vão ao banco.
                for k, v in zip(("calcada", "superficie", "iluminacao", "lisura"), c):
                    classes[k][v] += 1
                if not via_tem_atributo(*c, hw == "steps"):
                    cont["vias_sem_atributo"] += 1
                    continue
                cv.write_row((o.id, hw, nome_via(tags), *c, hw == "steps", geom))
                cont["vias"] += 1
                if cont["vias"] % 200_000 == 0:
                    log(f"  {cont['vias']:,} vias")
    with cur.copy("COPY ponto_pedestre (node_id, travessia, guia, piso_tatil, geom) FROM STDIN") as cp:
        for p in pontos:
            cp.write_row(p)
    cont["pontos"] = len(pontos)
    return {"contagens": dict(cont), "classes": {k: {str(kk): vv for kk, vv in v.items()} for k, v in classes.items()}}


# ---------------------------------------------------------------- relatório
def escrever_md(rel: dict, erros: list[str]) -> None:
    def tab(d: dict, c1: str) -> list[str]:
        return [f"| {c1} | n |", "|---|---:|"] + [f"| {k} | {v:,} |" for k, v in sorted(d.items(), key=lambda x: -x[1])]
    st, fa, osm = rel["setores"], rel["faces"], rel["osm"]
    L = [f"# Relatório da carga de caminhabilidade (ADR 0014)\n",
         f"Gerado por `pipelines/etl/caminhabilidade.py` em {rel['executada_em']}. "
         f"Status: **{'FALHOU' if erros else 'ok'}**.\n"]
    if erros:
        L += ["Verificações que falharam (carga revertida):", *[f"- {e}" for e in erros], ""]
    L += ["## Setores e Entorno (Censo 2022)\n", "| Item | Valor |", "|---|---:|",
          f"| Setores na malha | {st['carregados']:,} |",
          f"| Linhas de MG no Entorno (faces) | {fa['linhas_mg']:,} |",
          f"| Setores com Entorno carregados | {fa['carregadas']:,} |",
          f"| Setores sem Entorno | {st['carregados'] - fa['carregadas']:,} |",
          f"| Linhas inválidas (somas não fecham ou valor não numérico) | {fa['invalidas']} |",
          f"| Linhas sem setor na malha | {fa['sem_setor_na_malha']} |\n"]
    if fa["exemplos_invalidas"]:
        L += ["Exemplos de linhas inválidas:", *[f"- {e}" for e in fa["exemplos_invalidas"]], ""]
    L += ["## Vias e pontos de pedestre (OSM)\n", *tab(osm["contagens"], "Contagem"), ""]
    for k, rot in (("calcada", "Calçada"), ("superficie", "Superfície"), ("iluminacao", "Iluminação"),
                   ("lisura", "Lisura"), ("travessia", "Travessia (pontos)"), ("guia", "Guia (pontos)"),
                   ("piso_tatil", "Piso tátil (pontos)")):
        L += [f"### {rot}\n", *tab(osm["classes"][k], "Classe"), ""]
    DOC.parent.mkdir(parents=True, exist_ok=True)
    DOC.write_text("\n".join(L) + "\n", encoding="utf-8")


# ---------------------------------------------------------------- main
INDICES = ["setor_geom_idx", "via_pedestre_geom_idx", "ponto_pedestre_geom_idx"]


def main() -> int:
    baixar.main()  # idempotente: baixa o Entorno se faltar e registra em data/raw/fontes.json
    if not MG_PBF.exists():
        raise SystemExit(f"falta {MG_PBF}: rode pnpm rotas:preparar")
    filtrar_osm()

    log("setores (malha 2022)")
    setores = ler_setores()
    log(f"  {len(setores):,} setores")
    faces, rel_faces = ler_faces(set(setores.cd_setor))
    log(f"  Entorno: {rel_faces['carregadas']:,} setores")

    rel: dict = {"executada_em": datetime.now(timezone.utc).isoformat(timespec="seconds"),
                 "setores": {"carregados": len(setores)}, "faces": rel_faces}
    with psycopg.connect(DATABASE_URL) as conn:  # sem commit explícito = rollback ao sair com erro
        cur = conn.cursor()
        cur.execute(SCHEMA.read_text(encoding="utf-8"))
        cur.execute("TRUNCATE setor_entorno, setor, via_pedestre, ponto_pedestre")
        for i in INDICES:  # índices espaciais refeitos depois do COPY (bem mais rápido)
            cur.execute(f"DROP INDEX IF EXISTS {i}")
        with cur.copy("COPY setor (cd_setor, cd_mun, geom) FROM STDIN") as cp:
            for r in setores.itertuples():
                cp.write_row((r.cd_setor, r.cd_mun,
                              shapely.to_wkb(shapely.set_srid(r.geometry, 4326), hex=True, include_srid=True)))
        with cur.copy(f"COPY setor_entorno (cd_setor, {', '.join(COLUNAS_FACES.values())}) FROM STDIN") as cp:
            for linha in faces:
                cp.write_row(linha)
        log("vias e pontos do OSM")
        rel["osm"] = ler_osm(cur)
        log(f"  {rel['osm']['contagens']}")
        log("índices espaciais")
        cur.execute(SCHEMA.read_text(encoding="utf-8"))
        cur.execute("ANALYZE setor; ANALYZE setor_entorno; ANALYZE via_pedestre; ANALYZE ponto_pedestre")

        cont = {k: cur.execute(f"SELECT count(*) FROM {t}").fetchone()[0]
                for k, t in (("setores", "setor"), ("setores_com_entorno", "setor_entorno"), ("vias", "via_pedestre"))}
        erros = [f"{k}: {v:,} (mínimo {MINIMO[k]:,})" for k, v in cont.items() if v < MINIMO[k]]
        if rel_faces["linhas_mg"] and rel_faces["sem_setor_na_malha"] / rel_faces["linhas_mg"] > MAX_FACES_SEM_SETOR:
            erros.append(f"linhas do Entorno sem setor na malha: {rel_faces['sem_setor_na_malha']:,}")
        rel["verificacoes"] = {"contagens_no_banco": cont, "erros": erros}
        escrever_md(rel, erros)
        if erros:
            conn.rollback()
            log("CARGA REVERTIDA: " + "; ".join(erros))
            return 1
        conn.commit()
    log(f"ok: {json.dumps(rel['verificacoes']['contagens_no_banco'])}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
