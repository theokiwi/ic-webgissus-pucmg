"""Post coletado → registro pronto para gravar (ou o motivo de descarte)."""

from __future__ import annotations

import csv
from dataclasses import dataclass
from datetime import datetime, timedelta
from pathlib import Path

from etl.sentimentos.modelos import Post
from etl.sentimentos.relevancia import trecho_relevante
from etl.sentimentos.sentimento import classe, emocoes, polaridade, polos_presentes
from etl.sentimentos.termos import encontrar_termos
from etl.sentimentos.texto import idioma_provavel, tokens
from etl.sentimentos.vinculo import Gazetteer, Vinculo, vincular

RETENCAO = timedelta(days=7)   # decisão do autor (ADR 0012)
AMBIGUOS_CSV = Path(__file__).with_name("municipios_ambiguos.csv")


@dataclass(frozen=True)
class Registro:
    post: Post
    termos: list[str]
    categorias: list[str]
    polaridade: float
    classe: str
    emocoes: dict[str, float] | None
    polos: list[str]
    vinculo: Vinculo


def municipios_ambiguos(arq: Path = AMBIGUOS_CSV) -> set[str]:
    """Códigos IBGE dos municípios de nome ambíguo (lista revisada à mão)."""
    with arq.open(encoding="utf-8") as f:
        return {linha["cd"] for linha in csv.DictReader(f)}


def processar(post: Post, gaz: Gazetteer, agora: datetime) -> Registro | str:
    """Registro, ou o motivo do descarte: 'fora_janela', 'outro_idioma', 'sem_vinculo' ou 'sem_relevancia'.

    Só entra post criado dentro da janela de retenção. Assim um post já expurgado e visto de novo
    não é somado duas vezes nos agregados. Texto reconhecido como espanhol ou inglês fica de fora
    (o léxico é de português). Sem vínculo próprio, vale o do contexto (o vídeo de um comentário),
    mas a relevância precisa estar no próprio texto (relevancia.py).
    """
    if post.criado_em < agora - RETENCAO:
        return "fora_janela"
    if idioma_provavel(post.texto) in ("es", "en"):
        return "outro_idioma"
    toks = tokens(post.texto)
    achados = encontrar_termos(toks)
    v = vincular(toks, gaz, post.lon, post.lat)
    if v is None and post.contexto:
        ctx = tokens(post.contexto)
        v = vincular(ctx, gaz, post.contexto_lon, post.contexto_lat)
        achados = achados or encontrar_termos(ctx)
    if v is None:
        return "sem_vinculo"
    trecho = trecho_relevante(post.texto)
    if not trecho:
        return "sem_relevancia"
    pol = polaridade(trecho)
    emo = emocoes(trecho)
    return Registro(
        post=post,
        termos=[t for t, _ in achados],
        categorias=sorted({c for _, c in achados}),
        polaridade=pol,
        classe=classe(pol),
        emocoes=emo,
        polos=polos_presentes(emo),
        vinculo=v,
    )
