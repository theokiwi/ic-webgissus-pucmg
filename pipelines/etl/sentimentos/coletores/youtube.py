"""YouTube Data API v3: vídeos (título + descrição) e comentários.

Cota gratuita por projeto e por dia: 100 `search.list` (balde próprio) e 10.000 unidades para o resto
(`videos.list` e `commentThreads.list` custam 1 unidade por chamada).
"""

from __future__ import annotations

import itertools
from collections.abc import Iterable, Iterator, Sequence
from datetime import date, datetime

import httpx

from etl.sentimentos.modelos import Post, data_iso, get_json

API = "https://www.googleapis.com/youtube/v3"
BUSCAS_POR_DIA = 100
# Termos que se combinam com nomes de municípios no rodízio diário (ADR 0012).
TERMOS_COM_MUNICIPIO = ("UPA", "posto de saúde", "hospital", "UBS", "SUS", "SAMU", "vacina")


def consultas_do_dia(dia: date, termos: Sequence[str], municipios_populosos: Sequence[str],
                     limite: int = BUSCAS_POR_DIA) -> list[str]:
    """Todas as consultas "<termo> MG" e, no que sobrar da cota, pares termo + município em rodízio.

    O rodízio anda `sobra` pares por dia, então em poucos dias todos os pares são consultados.
    """
    base = [f"{t} MG" for t in termos][:limite]
    sobra = limite - len(base)
    pares = [f"{t} {m}" for m, t in itertools.product(municipios_populosos, TERMOS_COM_MUNICIPIO)]
    if sobra <= 0 or not pares:
        return base
    ini = (dia.toordinal() * sobra) % len(pares)
    return base + [pares[(ini + i) % len(pares)] for i in range(min(sobra, len(pares)))]


def post_de_video(v: dict) -> Post:
    s = v["snippet"]
    loc = (v.get("recordingDetails") or {}).get("location") or {}
    return Post(
        rede="youtube",
        id_externo=f"video:{v['id']}",
        url=f"https://www.youtube.com/watch?v={v['id']}",
        autor=s.get("channelTitle"),
        texto=f"{s.get('title', '')}\n{s.get('description', '')}".strip(),
        criado_em=data_iso(s["publishedAt"]),
        lon=loc.get("longitude"),
        lat=loc.get("latitude"),
    )


def post_de_comentario(thread: dict, video_id: str, video: Post | None = None) -> Post:
    c = thread["snippet"]["topLevelComment"]
    s = c["snippet"]
    return Post(
        rede="youtube",
        id_externo=f"comentario:{c['id']}",
        url=f"https://www.youtube.com/watch?v={video_id}&lc={c['id']}",
        autor=s.get("authorDisplayName"),
        texto=s.get("textOriginal") or s.get("textDisplay") or "",
        criado_em=data_iso(s["publishedAt"]),
        contexto=video.texto if video else None,
        contexto_lon=video.lon if video else None,
        contexto_lat=video.lat if video else None,
    )


def video_em_outra_lingua(v: dict) -> bool:
    """Vídeo com idioma declarado que não é português (o YouTube costuma não declarar)."""
    s = v["snippet"]
    lang = s.get("defaultAudioLanguage") or s.get("defaultLanguage") or ""
    return bool(lang) and not lang.lower().startswith("pt")


def cota_esgotada(e: httpx.HTTPStatusError) -> bool:
    """429 ou 403 `quotaExceeded`/`rateLimitExceeded`: a cota do dia acabou."""
    if e.response.status_code == 429:
        return True
    return e.response.status_code == 403 and any(
        k in e.response.text for k in ("quotaExceeded", "rateLimitExceeded", "dailyLimitExceeded"))


def coletar(cliente: httpx.Client, consultas: Iterable[str], desde: datetime, chave: str,
            detalhes: dict | None = None) -> Iterator[Post]:
    """Se a cota de buscas acabar no meio, segue com os vídeos já encontrados (anota em `detalhes`)."""
    rfc = desde.isoformat().replace("+00:00", "Z")
    ids: dict[str, None] = {}
    feitas = 0
    for q in consultas:
        try:
            d = get_json(cliente, f"{API}/search", params={
                "key": chave, "part": "id", "type": "video", "q": q, "order": "date", "maxResults": 50,
                "publishedAfter": rfc, "relevanceLanguage": "pt", "regionCode": "BR"})
        except httpx.HTTPStatusError as e:
            if not cota_esgotada(e):
                raise
            if detalhes is not None:
                detalhes["cota_esgotada_apos"] = feitas
            if feitas == 0:
                raise  # nada coletado: a coleta da rede fica registrada como falha
            break
        feitas += 1
        for it in d.get("items", []):
            ids.setdefault(it["id"]["videoId"], None)
    lista = list(ids)
    for i in range(0, len(lista), 50):
        d = get_json(cliente, f"{API}/videos", params={
            "key": chave, "part": "snippet,recordingDetails", "id": ",".join(lista[i:i + 50])})
        for v in d.get("items", []):
            if video_em_outra_lingua(v):
                continue
            video = post_de_video(v)
            yield video
            yield from _comentarios(cliente, video, desde, chave)


def _comentarios(cliente: httpx.Client, video: Post, desde: datetime, chave: str) -> Iterator[Post]:
    video_id = video.url.rsplit("=", 1)[-1]
    try:
        d = get_json(cliente, f"{API}/commentThreads", params={
            "key": chave, "part": "snippet", "videoId": video_id, "maxResults": 100,
            "order": "time", "textFormat": "plainText"})
    except httpx.HTTPStatusError as e:
        if e.response.status_code in (403, 404):  # comentários desativados ou vídeo removido
            return
        raise
    for th in d.get("items", []):
        p = post_de_comentario(th, video_id, video)
        if p.criado_em >= desde:
            yield p
