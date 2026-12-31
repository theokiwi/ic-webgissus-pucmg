"""Seleção de trechos sobre o serviço de saúde (ADR 0012)."""

from __future__ import annotations

import re

from etl.sentimentos.termos import dicionario, encontrar_termos
from etl.sentimentos.texto import limpar, tokens

# Expressões sobre o serviço. "Foi atendido", "socorrido" e "encaminhado" sozinhos
# também aparecem em boletins de ocorrência e não indicam avaliação.
_RECURSO = (r"(?:medicos?|profission(?:al|ais)|enfermeir[oa]s?|remedios?|medicamentos?|insumos?|"
            r"equipamentos?|leitos?|vagas?|vacinas?|ambulancias?|agua|energia|estrutura|rampas?)")
_SERVICO = re.compile(
    r"\b(?:filas?|superlotacao|superlotad[oa]s?|lotad[oa]s?|esperando|esperei|aguardando|"
    r"tempo de espera|horas? de espera|demor(?:a|ou|ando|aram)|atrasos?|"
    r"acessibilidade|inacessivel|precariedade|infraestrutura|sucatead[oa]s?|"
    r"mal atendid[oa]s?|bem atendid[oa]s?|descaso|negligencia|maus tratos|"
    r"humanizado|acolhimento|recusou atendimento|negou atendimento|atendimento suspenso|"
    r"agendamento de (?:consultas|exames)|fechad[oa]s?|sem acesso|sem atendimento|"
    r"nao fui atendid[oa]|nao atende|nao chegou|nao veio|nao funciona|"
    r"nenhum medic[oa]|medic[oa]s? nenhum|ninguem (?:atende|atendendo|atendeu)|"
    r"(?:nao consegui|dificuldade para|consegui) (?:agendar|marcar|consultar|ser atendid[oa])|"
    r"(?:consulta|exame|cirurgia) (?:cancelad[oa]|adiad[oa])|"
    rf"(?:sem|falta de|faltam?|faltou|nao tem|precisa de|disponibilidade de) {_RECURSO}|"
    rf"{_RECURSO} (?:em falta|indisponiveis|disponiveis))\b"
)
_ALVOS = "|".join(re.escape(" ".join(t)) for t in dicionario())
_ALVO = rf"(?:{_ALVOS}|atendimento|equipe|servico|cuidado|medic[oa]s?|enfermeir[oa]s?|recepcao)"
_QUALIDADE = (r"(?:excelente|otim[oa]|bom|boa|ruim|pessim[oa]|horrivel|maravilhos[oa]|"
              r"eficiente|ineficiente|rapid[oa]|lent[oa]|demorad[oa]|atencios[oa]s?|"
              r"educad[oa]s?|grosseir[oa]s?|limp[oa]|suj[oa])")
_AVALIACAO = re.compile(
    rf"\b(?:{_QUALIDADE} {_ALVO}|{_ALVO} (?:(?:foi|e|esta|estava|muito|super|sempre|bem|um|uma) )*{_QUALIDADE}|"
    rf"(?:parabens|agradeco|gratidao) (?:(?:ao|a|pelo|pela|para|o|toda) )*{_ALVO})\b"
)
# Palavras de atendimento que, na mesma frase, mostram que ela fala do serviço mesmo sem um termo da P1
# (revisão de 2026-12-31: "Médico nenhum atendendo ontem").
_SAUDE = re.compile(
    r"\b(?:medic[oa]s?|enfermeir[oa]s?|atendimento|atendid[oa]s?|atendendo|atende|atendeu|consultas?|"
    r"plantao|plantonistas?|remedios?|medicamentos?|exames?|cirurgias?|internad[oa]s?|internacao|leitos?|"
    r"ambulancias?|pediatras?|psiquiatras?)\b"
)
_SEPARADOR = re.compile(r"[.!?;\n]+|,?\s+(?:mas|porém|contudo)\s+", re.I)


def trecho_relevante(texto: str) -> str:
    """Trechos do próprio post que avaliam o serviço de saúde (ADR 0012, revisões de 14 e 31/12/2026).

    Uma frase entra se tiver indício de acesso, espera, recursos ou avaliação (`_SERVICO`, `_AVALIACAO`) e
    falar do serviço: um termo de serviço (P1) nela ou numa frase vizinha, ou uma palavra de atendimento
    (`_SAUDE`) nela mesma. O vínculo vindo de fora (o vídeo de um comentário) não conta: decisão do autor
    em 2026-12-31, depois de "a notícia que eu estava mais esperando" entrar só porque o vídeo era sobre saúde.
    """
    partes = [(p.strip(), tokens(p)) for p in _SEPARADOR.split(limpar(texto)) if p.strip()]
    mencoes = [bool(encontrar_termos(t)) for _, t in partes]
    selecionadas = []
    for i, (parte, palavras) in enumerate(partes):
        frase = " ".join(palavras)
        if not (any(mencoes[max(0, i - 1):i + 2]) or _SAUDE.search(frase)):
            continue
        if _SERVICO.search(frase) or _AVALIACAO.search(frase):
            selecionadas.append(parte)
    return ". ".join(selecionadas)
