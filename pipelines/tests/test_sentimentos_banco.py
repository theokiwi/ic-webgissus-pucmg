import psycopg
import pytest

from etl.sentimentos import banco


def test_conectar_insiste_ate_o_banco_voltar(monkeypatch):
    chamadas, esperas = [], []

    def falso(url, **_):
        chamadas.append(url)
        if len(chamadas) < 3:
            raise psycopg.OperationalError("SSL error: unexpected eof while reading")
        return "conexao"

    monkeypatch.setattr(banco.psycopg, "connect", falso)
    assert banco.conectar("url", espera_s=20, dormir=esperas.append) == "conexao"
    assert len(chamadas) == 3
    assert esperas == [20, 20]


def test_conectar_desiste_depois_das_tentativas(monkeypatch):
    def falso(url, **_):
        raise psycopg.OperationalError("fora do ar")

    monkeypatch.setattr(banco.psycopg, "connect", falso)
    esperas = []
    with pytest.raises(psycopg.OperationalError):
        banco.conectar("url", tentativas=3, dormir=esperas.append)
    assert len(esperas) == 2
