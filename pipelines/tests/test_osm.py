"""Regras das camadas OSM (ADR 0011)."""

import json

import pytest
import shapely
from shapely.geometry import LineString, Point, Polygon, box

from etl.osm import (
    classificar_area_protegida, classificar_uso_solo, classificar_via, fclass_da_linha, feicao_tippecanoe,
    ler_feicao, recortar,
)


@pytest.mark.parametrize("fclass,classe", [
    ("motorway", "rodovia"), ("motorway_link", "rodovia"), ("trunk", "rodovia"), ("trunk_link", "rodovia"),
    ("primary", "principal"), ("primary_link", "principal"), ("secondary", "secundaria"),
    ("secondary_link", "secundaria"),
])
def test_via_principal_com_nome_entra(fclass, classe):
    assert classificar_via({"fclass": fclass, "name": "Av. Amazonas", "ref": None}) == {
        "classe": classe, "nome": "Av. Amazonas", "ref": None}


@pytest.mark.parametrize("fclass", ["tertiary", "residential", "service", "track", "footway", "unclassified", None])
def test_via_fora_da_lista_nao_entra(fclass):
    assert classificar_via({"fclass": fclass, "name": "Rua X"}) is None


def test_via_so_com_numero_entra():
    assert classificar_via({"fclass": "trunk", "name": None, "ref": "BR-040"}) == {
        "classe": "rodovia", "nome": None, "ref": "BR-040"}


@pytest.mark.parametrize("nome,ref", [(None, None), ("", None), ("  ", ""), (None, " ")])
def test_via_sem_nome_nem_numero_nao_entra(nome, ref):
    assert classificar_via({"fclass": "primary", "name": nome, "ref": ref}) is None


@pytest.mark.parametrize("fclass,classe", [
    ("forest", "floresta"), ("park", "parque"), ("residential", "residencial"), ("farmland", "lavoura"),
    ("industrial", "industrial"),
])
def test_uso_solo_classes_escolhidas(fclass, classe):
    assert classificar_uso_solo({"fclass": fclass, "name": None}) == {"classe": classe, "nome": None}


@pytest.mark.parametrize("fclass", ["grass", "meadow", "scrub", "cemetery", "retail", "orchard", "farmyard"])
def test_uso_solo_outras_classes_ficam_de_fora(fclass):
    assert classificar_uso_solo({"fclass": fclass}) is None


@pytest.mark.parametrize("fclass,classe", [
    ("national_park", "parque_nacional"), ("nature_reserve", "reserva_natural"), ("iucn_1", "iucn_1"),
    ("iucn_7", "iucn_7"),
])
def test_area_protegida(fclass, classe):
    assert classificar_area_protegida({"fclass": fclass, "name": "Serra do Cipó"}) == {
        "classe": classe, "nome": "Serra do Cipó"}


def test_area_protegida_desconhecida():
    assert classificar_area_protegida({"fclass": "iucn_8"}) is None


def test_ler_feicao_tira_virgula_e_ignora_cabecalho():
    linha = '{ "type": "Feature", "properties": { "fclass": "park" }, "geometry": null },\n'
    assert ler_feicao(linha)["properties"]["fclass"] == "park"
    assert ler_feicao('"type": "FeatureCollection",') is None
    assert ler_feicao("]") is None


def test_fclass_da_linha():
    assert fclass_da_linha('{ "type": "Feature", "properties": { "osm_id": "1", "fclass": "trunk_link" } }') == "trunk_link"
    assert fclass_da_linha('{ "type": "Feature" }') is None


LIMITE = box(0, 0, 10, 10)
shapely.prepare(LIMITE)


def test_recortar_dentro_fica_igual():
    g = Polygon([(1, 1), (2, 1), (2, 2)])
    assert recortar(g, LIMITE).equals(g)


def test_recortar_fora_some():
    assert recortar(LineString([(20, 20), (30, 30)]), LIMITE) is None


def test_recortar_cruzando_a_divisa():
    r = recortar(LineString([(5, 5), (15, 5)]), LIMITE)
    assert r.geom_type == "LineString" and r.length == pytest.approx(5)


def test_recortar_poligono_que_so_encosta_nao_vira_linha():
    assert recortar(box(10, 0, 12, 2), LIMITE) is None


def test_feicao_tippecanoe_com_zoom_e_sem_nulos():
    f = json.loads(feicao_tippecanoe(Point(1.12345678, 2), {"classe": "rodovia", "nome": None}, 5))
    assert f["properties"] == {"classe": "rodovia"}
    assert f["tippecanoe"] == {"minzoom": 5}
    assert f["geometry"]["coordinates"] == [1.123457, 2.0]
