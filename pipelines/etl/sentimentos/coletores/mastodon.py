"""Mastodon: busca de texto autenticada (uma instância) + timelines públicas de hashtag (várias).

A busca de texto só existe com login e só acha posts que os autores deixaram indexáveis.
As timelines de hashtag são públicas, sem token. `uri` identifica o post na federação inteira,
então o mesmo post visto por duas instâncias não se repete.
"""

from __future__ import annotations

import html
import re
from collections.abc import Iterable, Iterator
from datetime import datetime

import httpx

from etl.sentimentos.modelos import Post, data_iso, get_json
from etl.sentimentos.texto import chave

INSTANCIAS_HASHTAG = ("https://mastodon.social", "https://mastodon.com.br", "https://bolha.us")
PAGINAS_BUSCA = 3
PAGINAS_HASHTAG = 5

_TAG = re.compile(r"<br\s*/?>|</p>\s*<p>", re.IGNORECASE)
_HTML = re.compile(r"<[^>]+>")


def texto_de_html(conteudo: str) -> str:
    return html.unescape(_HTML.sub("", _TAG.sub("\n", conteudo))).strip()


def post_de(st: dict) -> Post | None:
    """Status da API → Post. Reblogs e posts fora do português ficam de fora (None)."""
    if st.get("reblog") or not (st.get("language") or "").startswith("pt"):
        return None
    texto = texto_de_html(st.get("content") or "")
    if st.get("spoiler_text"):
        texto = f"{st['spoiler_text']}\n{texto}"
    return Post(
        rede="mastodon",
        id_externo=st["uri"],
        url=st.get("url") or st["uri"],
        autor=f"@{st['account']['acct']}",
        texto=texto,
        criado_em=data_iso(st["created_at"]),
    )


def hashtags(termos: Iterable[str]) -> list[str]:
    """Termos de uma palavra viram hashtags (sem acento, minúsculas): 'vacinação' → 'vacinacao'."""
    return sorted({k[0] for k in (chave(t) for t in termos) if len(k) == 1})


def coletar(cliente: httpx.Client, termos: list[str], desde: datetime,
            instancia: str | None, token: str | None, falhas: list[str] | None = None) -> Iterator[Post]:
    """Busca de texto (falha derruba a coleta) + hashtags (melhor esforço: instância fora do ar é pulada)."""
    falhas = falhas if falhas is not None else []
    if instancia and token:
        auth = {"Authorization": f"Bearer {token}"}
        for termo in termos:
            for pagina in range(PAGINAS_BUSCA):
                d = get_json(cliente, f"{instancia}/api/v2/search", headers=auth,
                             params={"q": termo, "type": "statuses", "limit": 40, "offset": 40 * pagina})
                sts = d.get("statuses", [])
                for st in sts:
                    p = post_de(st)
                    if p and p.criado_em >= desde:
                        yield p
                if len(sts) < 40:
                    break
    for inst in INSTANCIAS_HASHTAG:
        try:
            yield from _hashtags(cliente, inst, termos, desde)
        except httpx.TransportError as e:
            falhas.append(f"{inst}: {e!r}"[:200])


def _hashtags(cliente: httpx.Client, inst: str, termos: list[str], desde: datetime) -> Iterator[Post]:
    for tag in hashtags(termos):
        max_id = None
        for _ in range(PAGINAS_HASHTAG):
            params = {"limit": 40, **({"max_id": max_id} if max_id else {})}
            try:
                sts = get_json(cliente, f"{inst}/api/v1/timelines/tag/{tag}", params=params)
            except httpx.HTTPStatusError:
                break  # instância que exige login para timelines públicas
            for st in sts:
                p = post_de(st)
                if p and p.criado_em >= desde:
                    yield p
            if not sts or data_iso(sts[-1]["created_at"]) < desde:
                break
            max_id = sts[-1]["id"]
