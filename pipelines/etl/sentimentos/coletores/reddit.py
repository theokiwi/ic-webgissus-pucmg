"""Reddit: busca OAuth só de leitura (app-only). Só roda com app aprovado (Responsible Builder Policy)."""

from __future__ import annotations

from collections.abc import Iterable, Iterator
from datetime import datetime, timezone

import httpx

from etl.sentimentos.modelos import USER_AGENT, Post, get_json

SUBREDDITS = ("brasil", "BeloHorizonte", "minasgerais", "juizdefora", "uberlandia", "Contagem", "saude")


def post_de(filho: dict) -> Post:
    d = filho["data"]
    texto = f"{d.get('title', '')}\n{d.get('selftext', '')}".strip()
    return Post(
        rede="reddit",
        id_externo=d["name"],
        url=f"https://www.reddit.com{d['permalink']}",
        autor=f"u/{d['author']}" if d.get("author") else None,
        texto=texto,
        criado_em=datetime.fromtimestamp(float(d["created_utc"]), tz=timezone.utc),
    )


def entrar(cliente: httpx.Client, client_id: str, segredo: str) -> str:
    r = cliente.post("https://www.reddit.com/api/v1/access_token", auth=(client_id, segredo),
                     data={"grant_type": "client_credentials"}, headers={"User-Agent": USER_AGENT})
    r.raise_for_status()
    return r.json()["access_token"]


def coletar(cliente: httpx.Client, termos: Iterable[str], desde: datetime,
            client_id: str, segredo: str) -> Iterator[Post]:
    auth = {"Authorization": f"Bearer {entrar(cliente, client_id, segredo)}", "User-Agent": USER_AGENT}
    subs = "+".join(SUBREDDITS)
    for termo in termos:
        d = get_json(cliente, f"https://oauth.reddit.com/r/{subs}/search", headers=auth, params={
            "q": f'"{termo}"', "restrict_sr": 1, "sort": "new", "t": "week", "limit": 100})
        for filho in d.get("data", {}).get("children", []):
            if filho.get("kind") == "t3":
                p = post_de(filho)
                if p.criado_em >= desde:
                    yield p
