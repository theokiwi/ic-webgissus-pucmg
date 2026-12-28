"""Regras puras da caminhabilidade (ADR 0014): classes das tags OSM e faces de quadra do Censo 2022.

As classes gravadas aqui são as de packages/domain/src/caminhabilidade.ts (ClasseCalcada etc.).
O mapeamento das tags é interpretação do wiki do OSM (decisão técnica registrada no ADR 0014).
"""

from __future__ import annotations

from typing import Mapping

Tags = Mapping[str, str]

# ------------------------------------------------------------------ vias

# Vias que não existem ou não são de circulação: ficam fora da tabela.
HIGHWAY_FORA = {"proposed", "construction", "abandoned", "razed", "disused", "planned", "no", "platform",
                "bus_stop", "elevator", "emergency_bay", "rest_area", "services"}

VIA_PEDESTRE = {"footway", "pedestrian", "path", "steps", "living_street", "corridor"}
CALCADA_SIM = {"both", "left", "right", "separate", "yes"}
CALCADA_NAO = {"no", "none"}
CALCADA_LADO_SIM = {"yes", "separate"}

PAVIMENTADA = {"asphalt", "concrete", "paving_stones", "sett", "cobblestone", "unhewn_cobblestone", "paved",
               "metal", "wood", "chipseal", "bricks", "brick", "concrete_plates", "concrete_lanes", "tiles"}
NAO_PAVIMENTADA = {"unpaved", "gravel", "fine_gravel", "compacted", "dirt", "earth", "ground", "grass", "sand",
                   "mud", "rock", "pebblestone", "woodchips", "grass_paver"}

ILUMINADA = {"yes", "automatic", "24/7", "sunset-sunrise"}
LISURA = {"excellent": "boa", "good": "boa", "intermediate": "regular", "bad": "ruim", "very_bad": "ruim",
          "horrible": "ruim", "very_horrible": "ruim", "impassable": "ruim"}


def _v(tags: Tags, chave: str) -> str | None:
    v = tags.get(chave)
    if v is None:
        return None
    v = v.strip().lower()
    return v or None


def via_entra(tags: Tags) -> bool:
    hw = _v(tags, "highway")
    return hw is not None and hw not in HIGHWAY_FORA


def classificar_calcada(tags: Tags) -> str:
    """via_pedestre | com_calcada | sem_calcada | sem_info."""
    if _v(tags, "highway") in VIA_PEDESTRE:
        return "via_pedestre"
    s = _v(tags, "sidewalk")
    if s in CALCADA_SIM:
        return "com_calcada"
    lados = [_v(tags, f"sidewalk:{lado}") for lado in ("both", "left", "right")]
    if any(v in CALCADA_LADO_SIM for v in lados):
        return "com_calcada"
    if s in CALCADA_NAO or _v(tags, "sidewalk:both") == "no" or (
            _v(tags, "sidewalk:left") == "no" and _v(tags, "sidewalk:right") == "no"):
        return "sem_calcada"
    return "sem_info"


def classificar_superficie(tags: Tags) -> str:
    s = _v(tags, "surface")
    if s is None:
        return "sem_info"
    if s in PAVIMENTADA or s.startswith("concrete:"):
        return "pavimentada"
    if s in NAO_PAVIMENTADA:
        return "nao_pavimentada"
    return "sem_info"


def classificar_iluminacao(tags: Tags) -> str:
    v = _v(tags, "lit")
    if v in ILUMINADA:
        return "com"
    if v == "no":
        return "sem"
    return "sem_info"


def classificar_lisura(tags: Tags) -> str:
    return LISURA.get(_v(tags, "smoothness") or "", "sem_info")


def via_tem_atributo(calcada: str, superficie: str, iluminacao: str, lisura: str, escada: bool) -> bool:
    """A via traz alguma informação de pedestre? Sem nenhuma, ela não é gravada (ADR 0014).

    Para a API, uma via sem atributo e a ausência de via dão o mesmo resultado (tudo "sem informação"),
    então guardá-las só ocupa espaço: são cerca de metade das vias de MG.
    """
    return escada or any(c != "sem_info" for c in (calcada, superficie, iluminacao, lisura))


def nome_via(tags: Tags) -> str | None:
    n = (tags.get("name") or "").strip()
    return n or None


# ------------------------------------------------------------------ pontos

COM_FAIXA = {"marked", "zebra", "uncontrolled"}
SEM_MARCACAO = {"unmarked", "informal"}


def ponto_entra(tags: Tags) -> bool:
    return (_v(tags, "highway") == "crossing" or _v(tags, "crossing") is not None
            or _v(tags, "kerb") is not None or _v(tags, "tactile_paving") is not None)


def classificar_travessia(tags: Tags) -> str | None:
    """com_faixa | semaforo | sem_marcacao | sem_info; None se o ponto não é travessia."""
    c = _v(tags, "crossing")
    if (_v(tags, "highway") != "crossing" and c is None) or c == "no":  # crossing=no: travessia proibida
        return None
    if c == "traffic_signals" or _v(tags, "crossing:signals") == "yes":
        return "semaforo"
    marcas = _v(tags, "crossing:markings")
    if c in COM_FAIXA or (marcas is not None and marcas != "no"):
        return "com_faixa"
    if c in SEM_MARCACAO or marcas == "no":
        return "sem_marcacao"
    return "sem_info"


def classificar_guia(tags: Tags) -> str | None:
    """rebaixada | alta; None sem tag kerb ou com valor que não é nenhum dos dois."""
    k = _v(tags, "kerb")
    if k in ("lowered", "flush"):
        return "rebaixada"
    if k == "raised":
        return "alta"
    return None


def classificar_piso_tatil(tags: Tags) -> bool | None:
    t = _v(tags, "tactile_paving")
    if t == "yes":
        return True
    if t == "no":
        return False
    return None


# ------------------------------------------------------------------ Censo 2022: faces de quadra

# V05400–V05434 (dicionario_entorno_faces.xlsx) -> colunas de setor_entorno (infra/db/004_caminhabilidade.sql)
COLUNAS_FACES = {
    "V05400": "faces",
    "V05401": "circ_pesada", "V05402": "circ_leve", "V05403": "circ_pedestre", "V05404": "circ_aquavia",
    "V05405": "circ_saltado",
    "V05406": "pav_sim", "V05407": "pav_nao", "V05408": "pav_nd",
    "V05409": "bueiro_sim", "V05410": "bueiro_nao", "V05411": "bueiro_nd",
    "V05412": "luz_sim", "V05413": "luz_nao", "V05414": "luz_nd",
    "V05415": "onibus_sim", "V05416": "onibus_nao", "V05417": "onibus_nd",
    "V05418": "bici_sim", "V05419": "bici_nao", "V05420": "bici_nd",
    "V05421": "calcada_sim", "V05422": "calcada_nao", "V05423": "calcada_nd",
    "V05424": "obst_sim", "V05425": "obst_nao", "V05426": "obst_nd",
    "V05427": "rampa_sim", "V05428": "rampa_nao", "V05429": "rampa_nd",
    "V05430": "arv_0", "V05431": "arv_1a2", "V05432": "arv_3a4", "V05433": "arv_5mais", "V05434": "arv_saltado",
}

GRUPOS_QUE_SOMAM_FACES = [
    ["circ_pesada", "circ_leve", "circ_pedestre", "circ_aquavia", "circ_saltado"],
    ["pav_sim", "pav_nao", "pav_nd"],
    ["calcada_sim", "calcada_nao", "calcada_nd"],
    ["arv_0", "arv_1a2", "arv_3a4", "arv_5mais", "arv_saltado"],
]


class LinhaFacesInvalida(ValueError):
    pass


def faces_de_linha(linha: Mapping[str, str]) -> tuple[str, dict[str, int]]:
    """Linha do CSV do IBGE -> (cd_setor, contagens). Erro se faltar valor numérico ou as somas não fecharem."""
    cd = (linha.get("COD_SETOR_M22FINAL") or "").strip()
    if len(cd) != 15 or not cd.isdigit():
        raise LinhaFacesInvalida(f"código de setor inválido: {cd!r}")
    vals: dict[str, int] = {}
    for orig, col in COLUNAS_FACES.items():
        s = (linha.get(orig) or "").strip()
        if not s.isdigit():
            raise LinhaFacesInvalida(f"{cd}: {orig} não numérico ({s!r})")
        vals[col] = int(s)
    for grupo in GRUPOS_QUE_SOMAM_FACES:
        if sum(vals[c] for c in grupo) != vals["faces"]:
            raise LinhaFacesInvalida(f"{cd}: {'+'.join(grupo)} != faces")
    # Obstáculo e rampa só existem nas faces com calçada (conferido em MG, ADR 0014).
    for p in ("obst", "rampa"):
        if vals[f"{p}_sim"] + vals[f"{p}_nao"] != vals["calcada_sim"]:
            raise LinhaFacesInvalida(f"{cd}: {p} sim+não != faces com calçada")
    return cd, vals
