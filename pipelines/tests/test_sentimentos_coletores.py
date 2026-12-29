"""Conversão das respostas das APIs em Post (sem rede)."""

from datetime import date, datetime, timezone

from etl.sentimentos.coletores import bluesky, mastodon, reddit, youtube


def test_bluesky():
    p = bluesky.post_de({
        "uri": "at://did:plc:abc/app.bsky.feed.post/3kxyz", "indexedAt": "2026-12-13T10:00:00.000Z",
        "author": {"handle": "fulano.bsky.social"},
        "record": {"text": "UPA lotada", "createdAt": "2026-12-13T09:59:00.000Z"}})
    assert p.url == "https://bsky.app/profile/fulano.bsky.social/post/3kxyz"
    assert p.autor == "@fulano.bsky.social" and p.criado_em == datetime(2026, 12, 13, 9, 59, tzinfo=timezone.utc)


def test_mastodon_html_reblog_e_idioma():
    st = {"uri": "https://bolha.us/users/a/statuses/1", "url": "https://bolha.us/@a/1", "language": "pt",
          "created_at": "2026-12-13T10:00:00.000Z", "reblog": None, "spoiler_text": "",
          "account": {"acct": "a@bolha.us"}, "content": "<p>Posto de saúde &amp; UBS<br>fechados</p>"}
    p = mastodon.post_de(st)
    assert p.texto == "Posto de saúde & UBS\nfechados" and p.id_externo == st["uri"] and p.autor == "@a@bolha.us"
    assert mastodon.post_de(st | {"reblog": {"id": "2"}}) is None
    assert mastodon.post_de(st | {"language": "en"}) is None


def test_mastodon_hashtags_dos_termos_de_uma_palavra():
    assert mastodon.hashtags(["UPA", "posto de saúde", "vacinação", "SUS"]) == ["sus", "upa", "vacinacao"]


def test_youtube_video_e_comentario():
    v = youtube.post_de_video({"id": "abc", "snippet": {"title": "UPA", "description": "Contagem",
                                                       "channelTitle": "Canal", "publishedAt": "2026-12-13T10:00:00Z"},
                               "recordingDetails": {"location": {"latitude": -19.9, "longitude": -44.0}}})
    assert (v.id_externo, v.texto, v.lon, v.lat) == ("video:abc", "UPA\nContagem", -44.0, -19.9)
    c = youtube.post_de_comentario({"snippet": {"topLevelComment": {"id": "c1", "snippet": {
        "authorDisplayName": "Maria", "textOriginal": "Fui bem atendida", "publishedAt": "2026-12-13T11:00:00Z"}}}},
        "abc")
    assert c.url == "https://www.youtube.com/watch?v=abc&lc=c1" and c.id_externo == "comentario:c1"


def test_youtube_consultas_respeitam_a_cota_e_rodam():
    termos = ["UPA", "SUS"]
    mun = ["Belo Horizonte", "Uberlândia", "Contagem"]
    d1 = youtube.consultas_do_dia(date(2026, 12, 14), termos, mun, limite=5)
    d2 = youtube.consultas_do_dia(date(2026, 12, 15), termos, mun, limite=5)
    assert d1[:2] == ["UPA MG", "SUS MG"] and len(d1) == len(d2) == 5
    assert d1[2:] != d2[2:]
    assert len(youtube.consultas_do_dia(date(2026, 12, 14), termos * 60, mun)) == 100


def test_reddit():
    p = reddit.post_de({"kind": "t3", "data": {"name": "t3_x", "permalink": "/r/brasil/comments/x/a/",
                                               "author": "fulano", "title": "SUS em BH", "selftext": "fila",
                                               "created_utc": 1797000000}})
    assert p.url == "https://www.reddit.com/r/brasil/comments/x/a/" and p.texto == "SUS em BH\nfila"


def test_youtube_cota_esgotada_segue_com_os_videos_ja_achados():
    """Se a cota acaba no meio das buscas, os vídeos já encontrados ainda são lidos."""
    import httpx

    buscas = {"n": 0}

    def responder(req: httpx.Request) -> httpx.Response:
        if req.url.path.endswith("/search"):
            buscas["n"] += 1
            if buscas["n"] == 1:
                return httpx.Response(200, json={"items": [{"id": {"videoId": "abc"}}]})
            return httpx.Response(403, json={"error": {"errors": [{"reason": "quotaExceeded"}]}})
        if req.url.path.endswith("/videos"):
            return httpx.Response(200, json={"items": [{"id": "abc", "snippet": {
                "title": "UPA de Contagem", "description": "", "channelTitle": "c",
                "publishedAt": "2026-12-14T10:00:00Z"}}]})
        return httpx.Response(404)

    desde = datetime(2026, 12, 7, tzinfo=timezone.utc)
    detalhes: dict = {}
    with httpx.Client(transport=httpx.MockTransport(responder)) as cli:
        posts = list(youtube.coletar(cli, ["UPA MG", "SUS MG", "UBS MG"], desde, "k", detalhes))
    assert [p.id_externo for p in posts] == ["video:abc"]
    assert detalhes == {"cota_esgotada_apos": 1}
    assert buscas["n"] == 2

    with httpx.Client(transport=httpx.MockTransport(responder)) as cli:
        buscas["n"] = 1  # a primeira busca já falha: a rede é registrada como falha
        try:
            list(youtube.coletar(cli, ["UPA MG"], desde, "k", {}))
            raise AssertionError("deveria falhar")
        except httpx.HTTPStatusError:
            pass


def _mastodon_falso(monkeypatch, status_por_termo):
    """Busca do Mastodon que devolve um post por termo, ou o status de erro pedido; hashtags vazias."""
    import httpx

    from etl.sentimentos import modelos
    monkeypatch.setattr(modelos.time, "sleep", lambda s: None)

    def responder(req: httpx.Request) -> httpx.Response:
        if not req.url.path.endswith("/search"):
            return httpx.Response(200, json=[])
        termo = req.url.params["q"]
        if status := status_por_termo.get(termo):
            return httpx.Response(status)
        return httpx.Response(200, json={"statuses": [{
            "uri": f"https://m/{termo}", "url": None, "language": "pt", "created_at": "2026-12-28T10:00:00Z",
            "reblog": None, "spoiler_text": "", "account": {"acct": "a"}, "content": termo}]})
    return httpx.Client(transport=httpx.MockTransport(responder))


def test_mastodon_termo_com_503_nao_derruba_os_outros(monkeypatch):
    falhos: list[str] = []
    desde = datetime(2026, 12, 22, tzinfo=timezone.utc)
    with _mastodon_falso(monkeypatch, {"agente de saúde": 503}) as cli:
        posts = list(mastodon.coletar(cli, ["UPA", "agente de saúde", "SUS"], desde, "https://m", "t", [], falhos))
    assert [p.texto for p in posts] == ["UPA", "SUS"] and falhos == ["agente de saúde"]


def test_mastodon_falha_se_todos_os_termos_falham_ou_o_token_e_invalido(monkeypatch):
    import httpx
    import pytest
    desde = datetime(2026, 12, 22, tzinfo=timezone.utc)
    for status in ({"UPA": 503, "SUS": 503}, {"UPA": 401}):
        with _mastodon_falso(monkeypatch, status) as cli, pytest.raises(httpx.HTTPStatusError):
            list(mastodon.coletar(cli, ["UPA", "SUS"], desde, "https://m", "t", [], []))
