"""Polaridade (VADER + LeIA) e classes (ADR 0012, P3).

- Polaridade: `compound` do LeIA (adaptação do VADER ao português, MIT), de -1 a +1.
- Classe: positivo se ≥ 0,05; negativo se ≤ -0,05; neutro entre os dois (limiares padrão do VADER).
- Correções aprovadas pelo autor (2026-12-14):
  * negação: o LeIA traz "nao" e "dificilmente" no léxico de valência, e o VADER só inverte a palavra
    seguinte quando o negador NÃO está no léxico. Resultado: "Não gostei" saía positivo. Os negadores
    saem do léxico de valência e passam a só inverter;
  * léxico de saúde (lexico_saude.tsv): palavras de reclamação/elogio de atendimento que faltam no LeIA.
- Emoções (Hourglass, P5): NRC EmoLex em português (emocoes.py); nulas se o léxico não estiver presente.
"""

from __future__ import annotations

import csv
from functools import cache
from pathlib import Path

from etl.sentimentos import emocoes as nrc
from etl.sentimentos.termos import dicionario as termos_servico
from etl.sentimentos.texto import limpar, tokens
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
    a.lexicon.update(lexico_saude())
    return a


def polaridade(texto: str) -> float:
    """`compound` do LeIA sobre o texto sem URLs e menções."""
    return round(float(_analisador().polarity_scores(limpar(texto))["compound"]), 4)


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
