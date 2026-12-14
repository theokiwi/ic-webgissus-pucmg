"""Emoções do Hourglass a partir do NRC EmoLex em português (ADR 0012, P5).

O léxico não é versionado (licença do NRC: uso em pesquisa, sem redistribuição; o repositório é público).
Ele fica em data/raw/lexicos/ (o .zip oficial ou o arquivo Portuguese-NRC-EmoLex.txt) ou no caminho de
NRC_EMOLEX. Sem o arquivo, as emoções ficam nulas e a coleta continua.

Mapeamento Plutchik → Hourglass (P5, aprovado):
  introspecção:  alegria ← joy           | tristeza ← sadness
  temperamento:  calma ← trust           | raiva ← anger
  atitude:       agrado ← trust + joy    | aversão ← disgust
  sensibilidade: entusiasmo ← anticipation | medo ← fear
(surprise fica de fora). As palavras dos termos de serviço (P1) e dos tipos de unidade não contam:
no NRC, "hospital" carrega medo/tristeza/confiança e "remédio" alegria, e elas estão em quase todo post.
Escore do eixo = (positivas − negativas) / (positivas + negativas), de -1 a +1;
0 quando o texto não tem palavra do eixo.
"""

from __future__ import annotations

import csv
import io
import os
import zipfile
from collections.abc import Iterable
from functools import cache
from pathlib import Path

from etl.sentimentos.texto import chave

PASTA = Path("data/raw/lexicos")
EMOCOES_NRC = ("anger", "anticipation", "disgust", "fear", "joy", "sadness", "surprise", "trust")
EIXOS_NRC: dict[str, tuple[tuple[str, ...], tuple[str, ...]]] = {
    "introspeccao": (("joy",), ("sadness",)),
    "temperamento": (("trust",), ("anger",)),
    "atitude": (("trust", "joy"), ("disgust",)),
    "sensibilidade": (("anticipation",), ("fear",)),
}


def ler_nrc(linhas: Iterable[str]) -> dict[str, frozenset[str]]:
    """Arquivo por língua do NRC (TSV com cabeçalho) → palavra em português normalizada → emoções.

    A coluna da palavra é a que tem "portuguese" (ou "(pt)") no cabeçalho. Traduções repetidas
    (duas palavras em inglês com a mesma tradução) somam as emoções. Só entram palavras simples.
    """
    leitor = csv.reader(linhas, delimiter="\t")
    cab = [c.strip().lower() for c in next(leitor)]
    col_palavra = next(i for i, c in enumerate(cab) if "portuguese" in c or "(pt)" in c)
    cols = {e: cab.index(e) for e in EMOCOES_NRC}
    lex: dict[str, set[str]] = {}
    for linha in leitor:
        if len(linha) <= col_palavra:
            continue
        k = chave(linha[col_palavra])
        if len(k) != 1:
            continue
        emos = {e for e, i in cols.items() if linha[i].strip() == "1"}
        if emos:
            lex.setdefault(k[0], set()).update(emos)
    return {w: frozenset(e) for w, e in lex.items()}


def _arquivo() -> Path | None:
    if caminho := os.environ.get("NRC_EMOLEX"):
        return Path(caminho)
    candidatos = sorted(PASTA.glob("*Portuguese*EmoLex*.txt")) + sorted(PASTA.glob("NRC-Emotion-Lexicon*.zip"))
    return candidatos[0] if candidatos else None


@cache
def lexico() -> dict[str, frozenset[str]] | None:
    arq = _arquivo()
    if arq is None or not arq.exists():
        return None
    if arq.suffix == ".zip":
        with zipfile.ZipFile(arq) as z:
            nome = next(n for n in z.namelist() if "Portuguese" in n and n.endswith(".txt"))
            return ler_nrc(io.TextIOWrapper(z.open(nome), encoding="utf-8"))
    with arq.open(encoding="utf-8") as f:
        return ler_nrc(f)


def escores(toks: Iterable[str], lex: dict[str, frozenset[str]],
            ignorar: frozenset[str] = frozenset()) -> dict[str, float]:
    """Escores por eixo. `ignorar`: palavras do assunto (hospital, exame…) que não contam como emoção."""
    cont: dict[str, int] = dict.fromkeys(EMOCOES_NRC, 0)
    for t in toks:
        if t in ignorar:
            continue
        for e in lex.get(t, ()):
            cont[e] += 1
    out = {}
    for eixo, (pos, neg) in EIXOS_NRC.items():
        p, n = sum(cont[e] for e in pos), sum(cont[e] for e in neg)
        out[eixo] = round((p - n) / (p + n), 3) if p + n else 0.0
    return out
