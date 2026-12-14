"""Camadas OSM do mapa (ADR 0011): recorte Geofabrik em GeoJSON -> filtro -> recorte MG -> PMTiles.

Uso: pipelines/run.sh etl/camadas_osm.py

Entrada (não versionada): data/raw/osm/geofabrik/dadosgis_osm_{roads,landuse_a,protected_areas_a}_free_1.geojson
Saída: data/processed/tiles/osm-{rodovias,protegidas,uso-solo}.pmtiles

Os GeoJSONs têm uma feição por linha (saída do ogr2ogr); são lidos em fluxo, sem carregar tudo na memória.
"""

from __future__ import annotations

import subprocess
import sys
import time
from collections import Counter
from pathlib import Path
from typing import Callable

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import geopandas as gpd  # noqa: E402
import shapely  # noqa: E402
from shapely.geometry import shape  # noqa: E402

from etl.osm import (  # noqa: E402
    CLASSES_AREA_PROTEGIDA, CLASSES_USO_SOLO, CLASSES_VIA, ZOOM_MINIMO_VIA, classificar_area_protegida,
    classificar_uso_solo, classificar_via, fclass_da_linha, feicao_tippecanoe, ler_feicao, recortar,
)

ORIGEM = Path("data/raw/osm/geofabrik")
MALHA_MUN_ZIP = Path("data/raw/ibge/MG_Municipios_2024.zip")
INTERIM = Path("data/interim/osm")
TILES = Path("data/processed/tiles")


def log(msg: str) -> None:
    print(f"[{time.strftime('%H:%M:%S')}] {msg}", flush=True)


def limite_mg():
    """Contorno de MG pela malha municipal do IBGE 2024 (a mesma do ETL principal)."""
    malha = gpd.read_file(f"zip://{MALHA_MUN_ZIP}").to_crs(4326)
    mg = shapely.union_all(malha.geometry.values)
    shapely.prepare(mg)
    return mg


def filtrar(arq: Path, aceitas: set[str], classificar: Callable[[dict], dict | None], mg,
            saida: Path, zoom: Callable[[dict], int | None] = lambda p: None) -> Counter:
    """Lê `arq` em fluxo e grava GeoJSONSeq com as feições aceitas, recortadas em MG."""
    cont: Counter = Counter()
    saida.parent.mkdir(parents=True, exist_ok=True)
    with arq.open(encoding="utf-8") as ent, saida.open("w", encoding="utf-8") as sai:
        for i, linha in enumerate(ent):
            if fclass_da_linha(linha) not in aceitas:
                continue
            f = ler_feicao(linha)
            if f is None or f.get("geometry") is None:
                continue
            props = classificar(f["properties"])
            if props is None:
                cont["sem_nome_ou_classe"] += 1
                continue
            g = recortar(shape(f["geometry"]), mg)
            if g is None:
                cont["fora_de_mg"] += 1
                continue
            sai.write(feicao_tippecanoe(g, props, zoom(props)) + "\n")
            cont[props["classe"]] += 1
            if i and i % 200_000 == 0:
                log(f"  {arq.name}: {i:,} linhas lidas")
    return cont


def tippecanoe(saida: Path, camada: str, arq: Path, args: list[str]) -> None:
    saida.parent.mkdir(parents=True, exist_ok=True)
    cmd = ["tippecanoe", "-o", str(saida), "--force", "--quiet", "--temporary-directory", str(INTERIM.resolve()),
           "-L", f"{camada}:{arq}", *args]
    log("tippecanoe " + saida.name)
    subprocess.run(cmd, check=True)


def main() -> int:
    INTERIM.mkdir(parents=True, exist_ok=True)
    log("limite de MG (malha IBGE 2024)")
    mg = limite_mg()

    vias = INTERIM / "rodovias.geojsonseq"
    log("rodovias e avenidas principais")
    c = filtrar(ORIGEM / "dadosgis_osm_roads_free_1.geojson", set(CLASSES_VIA), classificar_via, mg, vias,
                zoom=lambda p: ZOOM_MINIMO_VIA[p["classe"]])
    log(f"  {dict(c)}")

    prot = INTERIM / "areas_protegidas.geojsonseq"
    log("áreas protegidas")
    c = filtrar(ORIGEM / "dadosgis_osm_protected_areas_a_free_1.geojson", set(CLASSES_AREA_PROTEGIDA),
                classificar_area_protegida, mg, prot)
    log(f"  {dict(c)}")

    uso = INTERIM / "uso_solo.geojsonseq"
    log("uso do solo")
    c = filtrar(ORIGEM / "dadosgis_osm_landuse_a_free_1.geojson", set(CLASSES_USO_SOLO), classificar_uso_solo,
                mg, uso)
    log(f"  {dict(c)}")

    tippecanoe(TILES / "osm-rodovias.pmtiles", "rodovias", vias,
               ["-Z5", "-z13", "--simplification=4", "--drop-densest-as-needed"])
    tippecanoe(TILES / "osm-protegidas.pmtiles", "areas_protegidas", prot,
               ["-Z5", "-z12", "--simplification=4", "--no-tile-size-limit"])
    tippecanoe(TILES / "osm-uso-solo.pmtiles", "uso_solo", uso,
               ["-Z7", "-z12", "--simplification=6", "--coalesce-densest-as-needed", "--drop-smallest-as-needed"])
    for t in sorted(TILES.glob("osm-*.pmtiles")):
        log(f"  {t.name}: {t.stat().st_size / 1e6:.1f} MB")
    return 0


if __name__ == "__main__":
    sys.exit(main())
