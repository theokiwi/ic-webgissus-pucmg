"""Termos de serviço usados na coleta e no vínculo (ADR 0012, proposta P1 aprovada pelo autor).

Organizados pelas categorias do ADR 0003 (slugs de packages/domain/categorias.json) mais `geral`.
A comparação é sem acento, sem diferenciar maiúsculas e por palavra inteira (ver texto.py).
O plural de cada termo também casa (decisão do autor, 2026-12-14) e é registrado como o termo no singular.
"""

from __future__ import annotations

from functools import cache

from etl.sentimentos.texto import chave, encontrar

GERAL = "geral"

TERMOS: dict[str, tuple[str, ...]] = {
    GERAL: ("SUS", "pelo SUS", "fila do SUS", "posto de saúde", "secretaria de saúde"),
    "atencao_basica": ("UBS", "unidade básica", "centro de saúde", "postinho", "PSF", "saúde da família",
                       "agente de saúde"),
    "urgencia": ("UPA", "pronto atendimento", "pronto-socorro", "SAMU"),
    "hospital": ("hospital", "santa casa", "maternidade", "hospital regional"),
    "laboratorio": ("exame pelo SUS", "marcar exame", "laboratório municipal"),
    "especialidades": ("policlínica", "centro de especialidades", "consulta com especialista",
                       "fila de especialista"),
    "saude_mental": ("CAPS", "CAPS AD", "CAPSi"),
    "farmacia": ("Farmácia de Minas", "farmácia popular", "remédio do SUS", "farmácia da UBS"),
    "vacinacao": ("vacina", "vacinação", "sala de vacina", "campanha de vacinação"),
    "hemocentro": ("Hemominas", "hemocentro", "doar sangue"),
    "promocao_saude": ("academia da saúde",),
}


# Formas no plural (lista explícita, revisável). Termos sem plural (SUS, SAMU, CAPS, nomes próprios) ficam de fora.
PLURAIS: dict[str, tuple[str, ...]] = {
    "fila do SUS": ("filas do SUS",),
    "posto de saúde": ("postos de saúde",),
    "secretaria de saúde": ("secretarias de saúde",),
    "UBS": ("UBSs",),
    "unidade básica": ("unidades básicas",),
    "centro de saúde": ("centros de saúde",),
    "postinho": ("postinhos",),
    "PSF": ("PSFs",),
    "agente de saúde": ("agentes de saúde",),
    "UPA": ("UPAs",),
    "pronto atendimento": ("prontos atendimentos",),
    "pronto-socorro": ("prontos-socorros", "pronto-socorros"),
    "hospital": ("hospitais",),
    "santa casa": ("santas casas",),
    "maternidade": ("maternidades",),
    "hospital regional": ("hospitais regionais",),
    "exame pelo SUS": ("exames pelo SUS",),
    "marcar exame": ("marcar exames",),
    "laboratório municipal": ("laboratórios municipais",),
    "policlínica": ("policlínicas",),
    "centro de especialidades": ("centros de especialidades",),
    "consulta com especialista": ("consultas com especialista", "consultas com especialistas",
                                  "consulta com especialistas"),
    "fila de especialista": ("filas de especialista", "fila de especialistas", "filas de especialistas"),
    "farmácia popular": ("farmácias populares",),
    "remédio do SUS": ("remédios do SUS",),
    "farmácia da UBS": ("farmácias da UBS",),
    "vacina": ("vacinas",),
    "vacinação": ("vacinações",),
    "sala de vacina": ("salas de vacina", "sala de vacinas", "salas de vacinas"),
    "campanha de vacinação": ("campanhas de vacinação",),
    "hemocentro": ("hemocentros",),
    "academia da saúde": ("academias da saúde",),
}


@cache
def dicionario() -> dict[tuple[str, ...], tuple[str, str]]:
    """chave normalizada (singular ou plural) → (termo no singular, como escrito na tabela; categoria)."""
    d: dict[tuple[str, ...], tuple[str, str]] = {}
    categoria = {t: cat for cat, termos in TERMOS.items() for t in termos}
    if desconhecidos := set(PLURAIS) - set(categoria):
        raise ValueError(f"plural de termo inexistente: {sorted(desconhecidos)}")
    for t, cat in categoria.items():
        for forma in (t, *PLURAIS.get(t, ())):
            k = chave(forma)
            if k in d:
                raise ValueError(f"forma repetida: {forma!r} ({d[k][0]} e {t})")
            d[k] = (t, cat)
    return d


def termos_de_busca() -> list[str]:
    """Todos os termos, na ordem da tabela (usados como consulta nas redes)."""
    return [t for termos in TERMOS.values() for t in termos]


def encontrar_termos(toks: tuple[str, ...]) -> list[tuple[str, str]]:
    """(termo, categoria) de cada termo de serviço presente no texto, sem repetição, na ordem em que aparecem."""
    vistos: dict[str, tuple[str, str]] = {}
    for _, _, (termo, cat) in encontrar(toks, dicionario()):
        vistos.setdefault(termo, (termo, cat))
    return list(vistos.values())
