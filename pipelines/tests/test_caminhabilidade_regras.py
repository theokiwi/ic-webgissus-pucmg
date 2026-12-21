"""Regras da caminhabilidade (ADR 0014)."""

import pytest

from etl.caminhabilidade_regras import (
    COLUNAS_FACES, LinhaFacesInvalida, classificar_calcada, classificar_guia, classificar_iluminacao,
    classificar_lisura, classificar_piso_tatil, classificar_superficie, classificar_travessia, faces_de_linha,
    nome_via, ponto_entra, via_entra, via_tem_atributo,
)


@pytest.mark.parametrize("hw,entra", [("residential", True), ("footway", True), ("trunk", True),
                                      ("proposed", False), ("construction", False), (None, False), ("", False)])
def test_via_entra(hw, entra):
    assert via_entra({"highway": hw} if hw is not None else {}) is entra


@pytest.mark.parametrize("classes, escada, tem", [
    (("sem_info", "sem_info", "sem_info", "sem_info"), False, False),
    (("sem_info", "sem_info", "sem_info", "sem_info"), True, True),       # escada sem outra tag
    (("via_pedestre", "sem_info", "sem_info", "sem_info"), False, True),  # footway sem tags
    (("sem_info", "pavimentada", "sem_info", "sem_info"), False, True),
    (("sem_info", "sem_info", "sem", "sem_info"), False, True),
    (("sem_info", "sem_info", "sem_info", "ruim"), False, True),
])
def test_via_tem_atributo(classes, escada, tem):
    assert via_tem_atributo(*classes, escada) is tem


@pytest.mark.parametrize("tags,classe", [
    ({"highway": "footway"}, "via_pedestre"),
    ({"highway": "footway", "footway": "sidewalk"}, "via_pedestre"),
    ({"highway": "steps"}, "via_pedestre"),
    ({"highway": "pedestrian"}, "via_pedestre"),
    ({"highway": "residential", "sidewalk": "both"}, "com_calcada"),
    ({"highway": "residential", "sidewalk": "separate"}, "com_calcada"),
    ({"highway": "residential", "sidewalk:left": "yes", "sidewalk:right": "no"}, "com_calcada"),
    ({"highway": "residential", "sidewalk:both": "separate"}, "com_calcada"),
    ({"highway": "residential", "sidewalk": "no"}, "sem_calcada"),
    ({"highway": "residential", "sidewalk": "none"}, "sem_calcada"),
    ({"highway": "residential", "sidewalk:both": "no"}, "sem_calcada"),
    ({"highway": "residential", "sidewalk:left": "no", "sidewalk:right": "no"}, "sem_calcada"),
    ({"highway": "residential", "sidewalk:left": "no"}, "sem_info"),
    ({"highway": "residential"}, "sem_info"),
    ({"highway": "residential", "sidewalk": " Both "}, "com_calcada"),
])
def test_calcada(tags, classe):
    assert classificar_calcada(tags) == classe


@pytest.mark.parametrize("surface,classe", [
    ("asphalt", "pavimentada"), ("paving_stones", "pavimentada"), ("concrete:plates", "pavimentada"),
    ("sett", "pavimentada"), ("unpaved", "nao_pavimentada"), ("dirt", "nao_pavimentada"),
    ("gravel", "nao_pavimentada"), ("algo_estranho", "sem_info"), (None, "sem_info"),
])
def test_superficie(surface, classe):
    assert classificar_superficie({"surface": surface} if surface else {}) == classe


@pytest.mark.parametrize("lit,classe", [("yes", "com"), ("automatic", "com"), ("24/7", "com"), ("no", "sem"),
                                        ("limited", "sem_info"), (None, "sem_info")])
def test_iluminacao(lit, classe):
    assert classificar_iluminacao({"lit": lit} if lit else {}) == classe


@pytest.mark.parametrize("s,classe", [("excellent", "boa"), ("good", "boa"), ("intermediate", "regular"),
                                      ("bad", "ruim"), ("horrible", "ruim"), ("xyz", "sem_info"), (None, "sem_info")])
def test_lisura(s, classe):
    assert classificar_lisura({"smoothness": s} if s else {}) == classe


def test_nome_via():
    assert nome_via({"name": " Rua da Bahia "}) == "Rua da Bahia"
    assert nome_via({"name": ""}) is None
    assert nome_via({}) is None


@pytest.mark.parametrize("tags,entra", [
    ({"highway": "crossing"}, True), ({"crossing": "marked"}, True), ({"kerb": "lowered"}, True),
    ({"tactile_paving": "yes"}, True), ({"highway": "traffic_signals"}, False), ({}, False),
])
def test_ponto_entra(tags, entra):
    assert ponto_entra(tags) is entra


@pytest.mark.parametrize("tags,classe", [
    ({"highway": "crossing", "crossing": "marked"}, "com_faixa"),
    ({"highway": "crossing", "crossing": "zebra"}, "com_faixa"),
    ({"highway": "crossing", "crossing": "uncontrolled"}, "com_faixa"),
    ({"highway": "crossing", "crossing:markings": "zebra"}, "com_faixa"),
    ({"highway": "crossing", "crossing": "traffic_signals"}, "semaforo"),
    ({"highway": "crossing", "crossing:signals": "yes", "crossing": "marked"}, "semaforo"),
    ({"highway": "crossing", "crossing": "unmarked"}, "sem_marcacao"),
    ({"highway": "crossing", "crossing:markings": "no"}, "sem_marcacao"),
    ({"highway": "crossing"}, "sem_info"),
    ({"crossing": "no"}, None),
    ({"kerb": "lowered"}, None),
])
def test_travessia(tags, classe):
    assert classificar_travessia(tags) == classe


@pytest.mark.parametrize("kerb,classe", [("lowered", "rebaixada"), ("flush", "rebaixada"), ("raised", "alta"),
                                         ("rolled", None), (None, None)])
def test_guia(kerb, classe):
    assert classificar_guia({"kerb": kerb} if kerb else {}) == classe


@pytest.mark.parametrize("t,v", [("yes", True), ("no", False), ("incorrect", None), (None, None)])
def test_piso_tatil(t, v):
    assert classificar_piso_tatil({"tactile_paving": t} if t else {}) is v


# Linha real do IBGE (setor 110001505000002, Rondônia), usada como exemplo coerente.
LINHA = dict(zip(
    ["COD_SETOR_M22FINAL", *COLUNAS_FACES],
    ["110001505000002", "101", "94", "6", "0", "0", "1", "56", "44", "1", "15", "85", "1", "88", "12", "1",
     "0", "100", "1", "0", "100", "1", "16", "84", "1", "15", "1", "85", "2", "14", "85", "21", "27", "20",
     "32", "1"],
))


def test_faces_de_linha():
    cd, v = faces_de_linha(LINHA)
    assert cd == "110001505000002"
    assert v["faces"] == 101
    assert v["calcada_sim"] == 16 and v["obst_sim"] == 15 and v["rampa_nao"] == 14
    assert v["arv_5mais"] == 32


def test_faces_soma_que_nao_fecha_da_erro():
    with pytest.raises(LinhaFacesInvalida):
        faces_de_linha({**LINHA, "V05421": "17"})


def test_faces_valor_nao_numerico_da_erro():
    with pytest.raises(LinhaFacesInvalida):
        faces_de_linha({**LINHA, "V05400": "X"})


def test_faces_codigo_invalido_da_erro():
    with pytest.raises(LinhaFacesInvalida):
        faces_de_linha({**LINHA, "COD_SETOR_M22FINAL": "123"})
