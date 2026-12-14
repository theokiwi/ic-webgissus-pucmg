"""Normalização de texto e busca de expressões por palavra inteira (ADR 0012, P1/P2).

Tudo é comparado sem acento e sem diferenciar maiúsculas. Uma expressão "casa" quando
a sequência de tokens dela aparece inteira na sequência de tokens do texto.
"""

from __future__ import annotations

import re
import unicodedata
from collections.abc import Iterable, Mapping
from typing import TypeVar

T = TypeVar("T")

_URL = re.compile(r"https?://\S+|www\.\S+", re.IGNORECASE)
_MENCAO = re.compile(r"(?<!\w)@[\w.\-]+(@[\w.\-]+)?")
_NAO_ALNUM = re.compile(r"[^a-z0-9]+")


def sem_acento(s: str) -> str:
    return unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode("ascii")


def limpar(texto: str) -> str:
    """Remove URLs e menções (@usuario, @usuario@instancia); mantém o resto como veio."""
    return _MENCAO.sub(" ", _URL.sub(" ", texto))


def tokens(texto: str) -> tuple[str, ...]:
    """Tokens minúsculos, sem acento, só letras e dígitos. Hashtags viram palavras (#UPA → upa)."""
    return tuple(t for t in _NAO_ALNUM.split(sem_acento(limpar(texto)).lower()) if t)


def chave(texto: str) -> tuple[str, ...]:
    """Chave de comparação de um nome ou termo (mesma normalização dos tokens do post)."""
    return tuple(t for t in _NAO_ALNUM.split(sem_acento(texto).lower()) if t)


def encontrar(toks: tuple[str, ...], dicionario: Mapping[tuple[str, ...], T],
              max_len: int | None = None) -> list[tuple[int, int, T]]:
    """Ocorrências das chaves do dicionário em `toks`, da esquerda para a direita.

    Em cada posição fica a chave mais longa; ocorrências sobrepostas a uma já aceita são ignoradas
    ("Santa Bárbara do Leste" não conta também como "Santa Bárbara"). Devolve (início, fim, valor).
    """
    if not dicionario:
        return []
    n_max = max_len or max(len(k) for k in dicionario)
    achados: list[tuple[int, int, T]] = []
    i = 0
    while i < len(toks):
        for n in range(min(n_max, len(toks) - i), 0, -1):
            v = dicionario.get(toks[i:i + n])
            if v is not None:
                achados.append((i, i + n, v))
                i += n
                break
        else:
            i += 1
    return achados


def contem(toks: tuple[str, ...], expressoes: Iterable[tuple[str, ...]]) -> bool:
    return bool(encontrar(toks, {e: True for e in expressoes}))


# Palavras frequentes que só existem (ou quase só) em uma das três línguas. Filtro técnico: o YouTube
# devolve vídeos em espanhol para "SUS MG" ("sus" = "seus"), e o léxico só entende português.
_MARCAS = {
    "pt": frozenset("nao voce voces sao tambem entao isso isto ele ela eles elas do da dos das na nos nas ao "
                    "pelo pela mais mas foi estou tem tinha aqui agora obrigado obrigada ja ate sem minha meu "
                    "muito quando onde porque fui fiquei esta estava dia hoje gente".split()),
    "es": frozenset("el los las del y es muy pero hay son ya cuando donde ellos nosotros usted gracias hola "
                    "tambien esto eso ahora mucho estoy tiene habia fue mi".split()),
    "en": frozenset("the and is are you of to with this that was were have has for not it on my your".split()),
}


def idioma_provavel(texto: str) -> str | None:
    """'pt', 'es', 'en' ou None (texto curto/sem marcas). Letras exclusivas decidem antes das palavras."""
    if re.search(r"[ñ¿¡]", texto, re.IGNORECASE):
        return "es"
    if re.search(r"[ãõç]", texto, re.IGNORECASE):
        return "pt"
    toks = tokens(texto)
    pontos = {lang: sum(t in marcas for t in toks) for lang, marcas in _MARCAS.items()}
    melhor = max(pontos, key=lambda k: pontos[k])
    if pontos[melhor] == 0 or list(pontos.values()).count(pontos[melhor]) > 1:
        return None
    return melhor
