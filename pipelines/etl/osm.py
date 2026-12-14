"""Regras puras das camadas OSM (recorte Geofabrik) usadas no mapa. Ver ADR 0011.

Decisão do autor: rodovias e avenidas principais com nome, áreas protegidas e classes de uso do solo
(floresta, parque, residencial, lavoura, industrial). Água e rios ficam de fora.
"""

from __future__ import annotations

import json
import re

import shapely
from shapely.geometry.base import BaseGeometry

# fclass da Geofabrik -> classe exibida. Só vias com nome ou número (ref) entram.
CLASSES_VIA = {
    "motorway": "rodovia", "motorway_link": "rodovia",
    "trunk": "rodovia", "trunk_link": "rodovia",
    "primary": "principal", "primary_link": "principal",
    "secondary": "secundaria", "secondary_link": "secundaria",
}
# Zoom mínimo de cada classe nos tiles (decisão técnica: menos detalhe longe).
ZOOM_MINIMO_VIA = {"rodovia": 5, "principal": 7, "secundaria": 9}

CLASSES_USO_SOLO = {
    "forest": "floresta",
    "park": "parque",
    "residential": "residencial",
    "farmland": "lavoura",
    "industrial": "industrial",
}

CLASSES_AREA_PROTEGIDA = {
    "national_park": "parque_nacional",
    "nature_reserve": "reserva_natural",
    **{f"iucn_{n}": f"iucn_{n}" for n in range(1, 8)},
}

_FCLASS = re.compile(r'"fclass":\s*"([a-z_0-9]+)"')


def _texto(v) -> str | None:
    if v is None:
        return None
    s = str(v).strip()
    return s or None


def fclass_da_linha(linha: str) -> str | None:
    """Lê o fclass sem decodificar o JSON (filtro rápido antes do json.loads)."""
    m = _FCLASS.search(linha)
    return m.group(1) if m else None


def ler_feicao(linha: str) -> dict | None:
    """Uma linha do GeoJSON da Geofabrik (uma feição por linha, vírgula no fim) -> dict, ou None."""
    s = linha.strip().rstrip(",")
    if not s.startswith('{ "type": "Feature"') and not s.startswith('{"type":"Feature"'):
        return None
    return json.loads(s)


def classificar_via(props: dict) -> dict | None:
    """Propriedades da via no tile, ou None se ela não entra (classe fora da lista ou sem nome/número)."""
    classe = CLASSES_VIA.get(props.get("fclass") or "")
    if classe is None:
        return None
    nome, ref = _texto(props.get("name")), _texto(props.get("ref"))
    if nome is None and ref is None:
        return None
    return {"classe": classe, "nome": nome, "ref": ref}


def classificar_uso_solo(props: dict) -> dict | None:
    classe = CLASSES_USO_SOLO.get(props.get("fclass") or "")
    if classe is None:
        return None
    return {"classe": classe, "nome": _texto(props.get("name"))}


def classificar_area_protegida(props: dict) -> dict | None:
    classe = CLASSES_AREA_PROTEGIDA.get(props.get("fclass") or "")
    if classe is None:
        return None
    return {"classe": classe, "nome": _texto(props.get("name"))}


def recortar(geom: BaseGeometry, limite: BaseGeometry) -> BaseGeometry | None:
    """Parte da geometria dentro do limite (que deve estar preparado com shapely.prepare)."""
    if geom.is_empty:
        return None
    if limite.contains_properly(geom):
        return geom
    if not limite.intersects(geom):
        return None
    if not geom.is_valid:
        geom = shapely.make_valid(geom)
    parte = geom.intersection(limite)
    if parte.is_empty:
        return None
    # Mantém só a dimensão original (descarta pontos/linhas soltos da interseção de polígonos).
    dim = shapely.get_dimensions(geom)
    partes = [g for g in shapely.get_parts(parte) if shapely.get_dimensions(g) == dim]
    if not partes:
        return None
    return partes[0] if len(partes) == 1 else shapely.union_all(partes) if dim == 2 else shapely.MultiLineString(partes)


def feicao_tippecanoe(geom: BaseGeometry, props: dict, zoom_minimo: int | None = None) -> str:
    """Linha GeoJSONSeq (coordenadas com 6 casas) com o zoom mínimo opcional do tippecanoe."""
    geom = shapely.set_precision(geom, 1e-6) if not geom.is_empty else geom
    f: dict = {"type": "Feature", "properties": {k: v for k, v in props.items() if v is not None},
               "geometry": json.loads(shapely.to_geojson(geom))}
    if zoom_minimo is not None:
        f["tippecanoe"] = {"minzoom": zoom_minimo}
    return json.dumps(f, ensure_ascii=False, separators=(",", ":"))
