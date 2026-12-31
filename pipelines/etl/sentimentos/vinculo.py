"""Vínculo de um post com Minas Gerais: posição exata, unidade ou município (ADR 0012, P2).

Regras do autor:
- precedência `exata` > `unidade` > `municipio`; cada post recebe um único vínculo;
- `exata`: o post tem coordenada dentro de MG;
- `unidade` (revisão de 2026-12-14, "tipo + nome"): o post cita um **tipo de unidade junto do nome**.
  * Nome do CNES que começa por um tipo de atenção básica (UBS, PSF, ESF, posto de saúde, centro de
    saúde, unidade básica…): vale qualquer tipo de atenção básica antes do resto do nome, com
    "do/da/de/dos/das" opcional no meio ("PSF PARA" ← "UBS Pará", "posto de saúde do Pará").
  * Nome que já começa por outro tipo (UPA X, Hospital X, Santa Casa X…): o nome inteiro, como está.
  * Nome sem tipo ("DIAGNOSTICO", "APAE"): um tipo qualquer antes do nome ("laboratório Diagnóstico").
  * Nome que se repete em mais de um município só vale se o post também citar o município da unidade;
  * Nome genérico (revisão de 2026-12-31): só o tipo e qualificadores como "municipal", "regional",
    "de misericórdia" ("HOSPITAL MUNICIPAL", "SANTA CASA DE MISERICORDIA", "POLICLINICA MUNICIPAL") só vale
    com o município da unidade citado, mesmo que seja único em MG. Esses nomes existem em todo o país:
    "Hospital Municipal de NH" (Novo Hamburgo, RS) caía no Hospital Municipal de Governador Valadares;
- `municipio`: o texto cita um termo de serviço (P1) e o nome de um município de MG como palavra inteira.
  Nome ambíguo (municipios_ambiguos.csv) só vale com "MG" ou "Minas" no texto. Apelidos (BH, JF, Moc, Udi)
  contam como o nome do município (decisão do autor, 2026-12-14);
- post sem nenhum desses vínculos não é gravado.

Decisões técnicas (não são regra de negócio):
- com vários nomes no mesmo texto vale o primeiro que satisfaz a regra;
- nome repetido dentro do mesmo município (duas "Farmácia Municipal" na mesma cidade) não identifica a unidade;
- unidade cujo nome (sem o tipo) é igual ao de um município de MG não aceita a preposição no meio:
  "posto de saúde de Contagem" fala do município, "UBS Contagem" fala da unidade;
- o nome precisa ter alguma palavra além do tipo ("UBS" sozinho não identifica nada) e essa sobra não pode
  ser só palavras gramaticais: "PSF PARA" (Pará) não casa com "unidade de saúde para avaliação".
"""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Callable, Iterable
from dataclasses import dataclass

from etl.sentimentos.termos import encontrar_termos
from etl.sentimentos.texto import chave, encontrar


def _chaves(*exprs: str) -> frozenset[tuple[str, ...]]:
    return frozenset(chave(e) for e in exprs)


# Tipos de atenção básica: equivalentes entre si.
TIPOS_AB = _chaves(
    "unidade básica de saúde da família", "unidade básica de saúde", "unidade basica saude", "unidade básica",
    "unidade de saúde da família", "unidade saúde da família", "unidade de saúde", "unidade saúde",
    "estratégia saúde da família", "estratégia de saúde da família", "programa saúde da família",
    "programa de saúde da família", "saúde da família", "centro de saúde", "posto de saúde",
    "ubsf", "ubs", "usf", "esf", "psf",
)
# Outros tipos que, no começo do nome do CNES, já identificam a unidade.
TIPOS_OUTROS = _chaves(
    "unidade de pronto atendimento", "pronto atendimento", "pronto socorro", "upa", "hospital", "santa casa",
    "maternidade", "policlínica", "centro de atenção psicossocial", "caps", "centro de especialidades", "centro",
    "farmácia", "drogaria", "laboratório", "clínica", "ambulatório", "academia da saúde", "academia de saúde",
    "academia", "hemocentro", "hemominas", "consultório", "samu",
)
TIPOS = TIPOS_AB | TIPOS_OUTROS
PREPOSICOES = frozenset({"do", "da", "de", "dos", "das"})
QUALIFICA_MG = _chaves("mg", "minas")
# Palavras gramaticais e algarismos romanos curtos: sozinhas não identificam uma unidade.
GRAMATICAIS = frozenset(
    "a o as os e de do da dos das em no na nos nas ao aos para pra pro por pelo pela com sem sob "
    "um uma que se i ii iii iv v".split())
# Qualificadores que não distinguem uma unidade de outras do mesmo tipo em outras cidades.
QUALIFICADORES_GENERICOS = frozenset(
    "municipal municipais regional estadual geral central publico publica popular filantropico filantropica "
    "misericordia caridade beneficente basica saude familia".split())
APELIDOS: dict[str, str] = {"BH": "3106200", "JF": "3136702", "Moc": "3143302", "Udi": "3170206"}


@dataclass(frozen=True)
class Municipio:
    cd: str            # IBGE, 7 dígitos
    nome: str
    lon: float         # ponto interior do polígono
    lat: float
    ambiguo: bool = False


@dataclass(frozen=True)
class Unidade:
    cnes: str
    nome: str
    cd_municipio: str
    lon: float
    lat: float


@dataclass(frozen=True)
class Vinculo:
    tipo: str          # 'exata' | 'unidade' | 'municipio'
    cd_municipio: str
    cnes: str | None
    lon: float
    lat: float


@dataclass(frozen=True)
class _Entrada:
    unidade: Unidade
    modo: str          # 'ab' (tipo AB antes) | 'livre' (nome já tem tipo) | 'tipo' (qualquer tipo antes)
    generico: bool = False


def _tipo_no_inicio(k: tuple[str, ...], tipos: frozenset[tuple[str, ...]]) -> tuple[str, ...] | None:
    achados = [t for t in tipos if k[:len(t)] == t]
    return max(achados, key=len) if achados else None


def entrada_unidade(nome: str) -> tuple[tuple[str, ...], str] | None:
    """(chave buscada no texto, modo) de uma unidade; None se o nome não tem nada além do tipo."""
    k = chave(nome)
    if (t := _tipo_no_inicio(k, TIPOS_AB)) is not None:
        resto = k[len(t):]
        return (resto, "ab") if _identifica(resto) else None
    if (t := _tipo_no_inicio(k, TIPOS_OUTROS)) is not None:
        return (k, "livre") if _identifica(k[len(t):]) else None
    return (k, "tipo") if _identifica(k) else None


def nome_generico(nome: str) -> bool:
    """O nome, sem o tipo do começo, só tem qualificadores genéricos e palavras gramaticais."""
    k = chave(nome)
    t = _tipo_no_inicio(k, TIPOS)
    return all(w in QUALIFICADORES_GENERICOS or w in GRAMATICAIS for w in k[len(t or ()):])


def _identifica(resto: tuple[str, ...]) -> bool:
    return any(w not in GRAMATICAIS for w in resto)


class Gazetteer:
    """Nomes de municípios e unidades de MG, prontos para busca no texto."""

    def __init__(self, municipios: Iterable[Municipio], unidades: Iterable[Unidade],
                 municipio_do_ponto: Callable[[float, float], str | None]):
        self.municipios = {m.cd: m for m in municipios}
        self.mun_por_chave: dict[tuple[str, ...], Municipio] = {}
        for m in self.municipios.values():
            k = chave(m.nome)
            if k in self.mun_por_chave:
                raise ValueError(f"nome de município repetido em MG: {m.nome}")
            self.mun_por_chave[k] = m
        for apelido, cd in APELIDOS.items():
            if cd in self.municipios:
                m = self.municipios[cd]
                self.mun_por_chave[chave(apelido)] = Municipio(m.cd, m.nome, m.lon, m.lat, ambiguo=False)
        por_chave: dict[tuple[str, ...], list[_Entrada]] = defaultdict(list)
        for u in unidades:
            if (e := entrada_unidade(u.nome)) is not None:
                por_chave[e[0]].append(_Entrada(u, e[1], nome_generico(u.nome)))
        self.uni_por_chave = dict(por_chave)
        self.municipio_do_ponto = municipio_do_ponto


def vincular(toks: tuple[str, ...], gaz: Gazetteer,
             lon: float | None = None, lat: float | None = None) -> Vinculo | None:
    """Aplica as regras de P2 aos tokens de um post (ver texto.tokens)."""
    mun_citados = [m for _, _, m in encontrar(toks, gaz.mun_por_chave)]
    cds_citados = {m.cd for m in mun_citados}
    unidade = _unidade_citada(toks, gaz, cds_citados)

    if lon is not None and lat is not None:
        cd = gaz.municipio_do_ponto(lon, lat)
        if cd is not None:
            cnes = unidade.cnes if unidade is not None and unidade.cd_municipio == cd else None
            return Vinculo("exata", cd, cnes, lon, lat)

    if unidade is not None:
        return Vinculo("unidade", unidade.cd_municipio, unidade.cnes, unidade.lon, unidade.lat)

    if mun_citados and encontrar_termos(toks):
        qualificado = bool(encontrar(toks, {q: True for q in QUALIFICA_MG}))
        for m in mun_citados:
            if not m.ambiguo or qualificado:
                return Vinculo("municipio", m.cd, None, m.lon, m.lat)
    return None


def _tipo_antes(toks: tuple[str, ...], ini: int, tipos: frozenset[tuple[str, ...]], com_preposicao: bool) -> bool:
    fins = [ini]
    if com_preposicao and ini > 0 and toks[ini - 1] in PREPOSICOES:
        fins.append(ini - 1)
    return any(toks[max(0, f - len(t)):f] == t for f in fins for t in tipos)


def _unidade_citada(toks: tuple[str, ...], gaz: Gazetteer, cds_citados: set[str]) -> Unidade | None:
    for ini, fim, entradas in encontrar(toks, gaz.uni_por_chave):
        validas = [e.unidade for e in entradas if _vale(toks, ini, toks[ini:fim], e.modo, gaz)
                   and (not e.generico or e.unidade.cd_municipio in cds_citados)]
        if len({u.cd_municipio for u in validas}) > 1:
            validas = [u for u in validas if u.cd_municipio in cds_citados]
        if len(validas) == 1:
            return validas[0]
    return None


def _vale(toks: tuple[str, ...], ini: int, k: tuple[str, ...], modo: str, gaz: Gazetteer) -> bool:
    if modo == "livre":
        return True
    return _tipo_antes(toks, ini, TIPOS_AB if modo == "ab" else TIPOS, com_preposicao=k not in gaz.mun_por_chave)
