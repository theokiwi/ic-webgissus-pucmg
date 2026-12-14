"""Revisa a relevância dos posts anteriores ao filtro. Só grava com --aplicar."""

from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path

import psycopg

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from etl.sentimentos.banco import FUSO, POLOS, aplicar_schema  # noqa: E402
from etl.sentimentos.relevancia import trecho_relevante  # noqa: E402
from etl.sentimentos.sentimento import polos_presentes  # noqa: E402
from etl.sentimentos.termos import encontrar_termos  # noqa: E402
from etl.sentimentos.texto import tokens  # noqa: E402


def revisar(con: psycopg.Connection, aplicar: bool) -> None:
    if aplicar:
        aplicar_schema(con)
    # Um comentário pode ter herdado os termos do vídeo, que não é armazenado.
    linhas = con.execute(f"""
        SELECT rede, id_externo, texto, termos, cd_municipio, cnes, classe, polaridade,
               emocoes, (criado_em AT TIME ZONE '{FUSO}')::date
        FROM sentimentos.post
        WHERE {('relevante' if aplicar else "coalesce((to_jsonb(post)->>'relevante')::boolean, true)")}
        ORDER BY rede, id_externo {'FOR UPDATE' if aplicar else ''}
    """).fetchall()
    excluidos = 0
    for rede, chave, texto, termos, cd, cnes, classe, pol, emo, dia in linhas:
        herdado = bool(termos and not encontrar_termos(tokens(texto)))
        if trecho_relevante(texto, contexto_saude=bool(cnes or herdado)):
            continue
        excluidos += 1
        if not aplicar:
            continue
        # Subtrair só a contribuição deste post preserva os dados já anonimizados do mesmo dia.
        polos = polos_presentes(emo)
        colunas = ["n", "n_positivo", "n_neutro", "n_negativo", *POLOS]
        valores = [1, *(int(classe == c) for c in ("positivo", "neutro", "negativo")),
                   *(int(p in polos) for p in POLOS)]
        ajuste = ", ".join(f"{c} = {c} - %s" for c in colunas)
        resultado = con.execute(f"""
            UPDATE sentimentos.agregado_dia SET {ajuste}, soma_polaridade = soma_polaridade - %s
            WHERE dia = %s AND cd_municipio = %s AND cnes IS NOT DISTINCT FROM %s AND rede = %s
            RETURNING {', '.join(colunas)}
        """, (*valores, pol, dia, cd, cnes, rede)).fetchone()
        if not resultado or min(resultado) < 0 or sum(resultado[1:4]) != resultado[0]:
            raise ValueError("Agregado inconsistente. Revisão cancelada.")
        con.execute("UPDATE sentimentos.post SET relevante = false WHERE rede = %s AND id_externo = %s",
                    (rede, chave))
    print(f"Analisados: {len(linhas)}. Fora do recorte: {excluidos}. Aplicar: {aplicar}.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--aplicar", action="store_true")
    args = parser.parse_args()
    with psycopg.connect(os.environ["DATABASE_URL"]) as conexao:
        revisar(conexao, args.aplicar)
