"""Polaridade (VADER + LeIA) e classes (ADR 0012, P3).

- Polaridade: `compound` do LeIA (adaptação do VADER ao português, MIT), de -1 a +1.
- Classe: positivo se ≥ 0,05; negativo se ≤ -0,05; neutro entre os dois (limiares padrão do VADER).
- Correções aprovadas pelo autor (2026-12-14):
  * negação: o LeIA traz "nao" e "dificilmente" no léxico de valência, e o VADER só inverte a palavra
    seguinte quando o negador NÃO está no léxico. Resultado: "Não gostei" saía positivo. Os negadores
    saem do léxico de valência e passam a só inverter;
  * léxico de saúde (lexico_saude.tsv): palavras de reclamação/elogio de atendimento que faltam no LeIA.
- Correções aprovadas pelo autor (2026-12-31):
  * as palavras do assunto (termos de serviço e tipos de unidade) não têm valência: o LeIA, traduzido do
    inglês, dá nota positiva a "pronto" e "socorro" (pronto-socorro) e a "popular" (farmácia popular);
  * o léxico de saúde aceita expressões ("sem medico", "ninguem atendendo"), sem acento e em minúsculas.
- Emoções (Hourglass, P5): NRC EmoLex em português (emocoes.py); nulas se o léxico não estiver presente.
"""

from __future__ import annotations

import csv
import re
from functools import cache
from pathlib import Path

from etl.sentimentos import emocoes as nrc
from etl.sentimentos.termos import dicionario as termos_servico
from etl.sentimentos.texto import limpar, sem_acento, tokens
from etl.sentimentos.vinculo import GRAMATICAIS, TIPOS

LEXICO_SAUDE = Path(__file__).with_name("lexico_saude.tsv")

LIMIAR = 0.05

# Eixos do Hourglass: (eixo, polo positivo, polo negativo). Os nomes são os da interface.
EIXOS: tuple[tuple[str, str, str], ...] = (
    ("introspeccao", "alegria", "tristeza"),
    ("temperamento", "calma", "raiva"),
    ("atitude", "agrado", "aversao"),
    ("sensibilidade", "entusiasmo", "medo"),
)
POLOS: tuple[str, ...] = tuple(p for _, pos, neg in EIXOS for p in (pos, neg))


def lexico_saude() -> dict[str, float]:
    with LEXICO_SAUDE.open(encoding="utf-8") as f:
        return {linha["palavra"]: float(linha["valor"]) for linha in csv.DictReader(f, delimiter="\t")}


@cache
def _analisador():
    from LeIA import SentimentIntensityAnalyzer
    from LeIA.leia import NEGATE
    a = SentimentIntensityAnalyzer()
    for negador in NEGATE:
        a.lexicon.pop(negador, None)
    saude = lexico_saude()
    # Valor 0 no léxico de saúde tira a palavra do léxico. Uma palavra com valência 0 em caixa alta ("NH")
    # ainda receberia a ênfase de maiúsculas do VADER, que nesse caso sai negativa.
    for palavra in (*palavras_do_assunto(), *(p for p, v in saude.items() if v == 0)):
        a.lexicon.pop(palavra, None)
    a.lexicon.update({p.replace(" ", "_"): v for p, v in saude.items() if v != 0})
    # As expressões já trazem a negação ("sem medico"): um "não" até 3 palavras antes não as inverte
    # ("não tinha médico, sem médico de novo" saía positivo).
    expressoes = {p.replace(" ", "_") for p in saude if " " in p}
    negacao = a._negation_check

    def _negacao(valence, palavras, inicio, i):
        return valence if str(palavras[i]).lower() in expressoes else negacao(valence, palavras, inicio, i)

    a._negation_check = _negacao
    return a


@cache
def _expressoes() -> tuple[tuple[re.Pattern[str], str], ...]:
    """Expressões do léxico de saúde, da mais longa à mais curta, e o token que as representa."""
    frases = sorted((p for p in lexico_saude() if " " in p), key=len, reverse=True)
    padroes = []
    for f in frases:
        corpo = r"\s+".join(re.escape(w) for w in f.split())
        padroes.append((re.compile(r"\b" + corpo + r"\b", re.I), f.replace(" ", "_")))
    return tuple(padroes)


def _preparar(texto: str) -> str:
    # O LeIA também tira os acentos; aqui isso vem antes para as expressões casarem. A caixa alta fica.
    t = sem_acento(limpar(texto))
    for padrao, token in _expressoes():
        t = padrao.sub(token, t)
    return t


def polaridade(texto: str) -> float:
    """`compound` do LeIA sobre o texto sem URLs e menções."""
    return round(float(_analisador().polarity_scores(_preparar(texto))["compound"]), 4)


def classe(compound: float) -> str:
    if compound >= LIMIAR:
        return "positivo"
    if compound <= -LIMIAR:
        return "negativo"
    return "neutro"


@cache
def palavras_do_assunto() -> frozenset[str]:
    """Palavras dos termos de serviço (com plurais) e dos tipos de unidade, fora as gramaticais."""
    return frozenset(w for k in (*termos_servico(), *TIPOS) for w in k) - GRAMATICAIS


def emocoes(texto: str) -> dict[str, float] | None:
    """Escore de -1 a +1 por eixo do Hourglass. None se o NRC EmoLex não estiver disponível."""
    lex = nrc.lexico()
    return None if lex is None else nrc.escores(tokens(texto), lex, palavras_do_assunto())


def polos_presentes(emo: dict[str, float] | None) -> list[str]:
    """Polos contados no agregado: o positivo se o eixo > 0, o negativo se < 0."""
    if not emo:
        return []
    out = []
    for eixo, pos, neg in EIXOS:
        v = emo.get(eixo, 0.0)
        if v > 0:
            out.append(pos)
        elif v < 0:
            out.append(neg)
    return out
