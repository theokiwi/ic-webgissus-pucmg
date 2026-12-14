"""Bluesky: app.bsky.feed.searchPosts autenticado (conta de serviço + senha de app)."""

from __future__ import annotations

from collections.abc import Iterable, Iterator
from datetime import datetime

import httpx

from etl.sentimentos.modelos import Post, data_iso, get_json

PDS = "https://bsky.social/xrpc"
PAGINAS_POR_TERMO = 5


def post_de(item: dict) -> Post:
    """Um item de `posts` do searchPosts → Post."""
    rkey = item["uri"].rsplit("/", 1)[-1]
    handle = item["author"]["handle"]
    rec = item["record"]
    return Post(
        rede="bluesky",
        id_externo=item["uri"],
        url=f"https://bsky.app/profile/{handle}/post/{rkey}",
        autor=f"@{handle}",
        texto=rec.get("text", ""),
        criado_em=data_iso(rec.get("createdAt") or item["indexedAt"]),
    )


def entrar(cliente: httpx.Client, handle: str, senha_app: str) -> str:
    r = cliente.post(f"{PDS}/com.atproto.server.createSession",
                     json={"identifier": handle, "password": senha_app})
    r.raise_for_status()
    return r.json()["accessJwt"]


def coletar(cliente: httpx.Client, termos: Iterable[str], desde: datetime,
            handle: str, senha_app: str) -> Iterator[Post]:
    auth = {"Authorization": f"Bearer {entrar(cliente, handle, senha_app)}"}
    for termo in termos:
        cursor = None
        for _ in range(PAGINAS_POR_TERMO):
            params = {"q": termo, "lang": "pt", "sort": "latest", "limit": 100,
                      "since": desde.isoformat().replace("+00:00", "Z")}
            if cursor:
                params["cursor"] = cursor
            d = get_json(cliente, f"{PDS}/app.bsky.feed.searchPosts", params=params, headers=auth)
            for item in d.get("posts", []):
                yield post_de(item)
            cursor = d.get("cursor")
            if not cursor or not d.get("posts"):
                break
