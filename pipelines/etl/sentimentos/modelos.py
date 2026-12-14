"""Tipos compartilhados pelos coletores e pela gravação."""

from __future__ import annotations

import time
from dataclasses import dataclass
from datetime import datetime

import httpx

REDES = ("bluesky", "mastodon", "youtube", "reddit")
USER_AGENT = "webgis-sus-mg-coleta/0.1 (pesquisa academica; leitura de posts publicos)"


@dataclass(frozen=True)
class Post:
    rede: str
    id_externo: str
    url: str
    autor: str | None
    texto: str
    criado_em: datetime      # sempre com fuso
    lon: float | None = None
    lat: float | None = None
    # Texto e posição do item "pai" (o vídeo, para um comentário do YouTube). Usados no vínculo
    # quando o próprio texto não liga o post a MG (decisão do autor, 2026-12-14).
    contexto: str | None = None
    contexto_lon: float | None = None
    contexto_lat: float | None = None


def data_iso(s: str) -> datetime:
    """ISO 8601 das APIs (com 'Z' ou offset) → datetime com fuso."""
    d = datetime.fromisoformat(s.replace("Z", "+00:00"))
    if d.tzinfo is None:
        raise ValueError(f"data sem fuso: {s}")
    return d


def get_json(cliente: httpx.Client, url: str, **kw) -> dict:
    """GET com uma nova tentativa em timeout, 429 ou 5xx (respeita Retry-After até 60 s)."""
    for tentativa in range(2):
        try:
            r = cliente.get(url, **kw)
        except httpx.TimeoutException:
            if tentativa == 0:
                continue
            raise
        if r.status_code == 429 or r.status_code >= 500:
            if tentativa == 0:
                time.sleep(min(float(r.headers.get("retry-after", "5") or 5), 60))
                continue
        r.raise_for_status()
        return r.json()
    raise AssertionError("inalcançável")
