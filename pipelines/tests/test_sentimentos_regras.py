"""Especificação das regras do mapa de sentimentos (ADR 0012: P1 termos, P2 vínculo, P3 classes)."""

import csv
from datetime import datetime, timedelta, timezone

import pytest

from etl.sentimentos.modelos import Post
from etl.sentimentos.processamento import AMBIGUOS_CSV, municipios_ambiguos, processar
from etl.sentimentos.sentimento import classe, polaridade, polos_presentes
from etl.sentimentos.termos import TERMOS, encontrar_termos, termos_de_busca
from etl.sentimentos.texto import encontrar, idioma_provavel, tokens
from etl.sentimentos.vinculo import Gazetteer, Municipio, Unidade, entrada_unidade, nome_generico, vincular

# ------------------------------------------------------------------ texto
def test_tokens_sem_acento_maiusculas_urls_e_mencoes():
    assert tokens("Fui na #UPA de Contagem: péssimo! https://x.co/a @fulano@bolha.us") == (
        "fui", "na", "upa", "de", "contagem", "pessimo")


def test_encontrar_prefere_a_chave_mais_longa_sem_sobrepor():
    d = {("santa", "barbara"): "SB", ("santa", "barbara", "do", "leste"): "SBL", ("leste",): "L"}
    assert [v for _, _, v in encontrar(tokens("Santa Bárbara do Leste"), d)] == ["SBL"]


# ------------------------------------------------------------------ termos (P1)
def test_termos_por_palavra_inteira_sem_acento():
    assert encontrar_termos(tokens("Fila do SUS na unidade basica, depois VACINAÇÃO")) == [
        ("fila do SUS", "geral"), ("unidade básica", "atencao_basica"), ("vacinação", "vacinacao")]


@pytest.mark.parametrize("texto", ["susto enorme", "upar o personagem", "capsula", "vacinado"])
def test_termo_nao_casa_dentro_de_outra_palavra(texto):
    assert encontrar_termos(tokens(texto)) == []


def test_categorias_dos_termos_sao_slugs_validos():
    from etl.classificacao import slugs_validos
    assert set(TERMOS) - {"geral"} <= set(slugs_validos())
    assert len(termos_de_busca()) == len(set(termos_de_busca()))


# ------------------------------------------------------------------ vínculo (P2, revisão "tipo + nome")
BH = Municipio("3106200", "Belo Horizonte", -43.9, -19.9)
CONTAGEM = Municipio("3118601", "Contagem", -44.0, -19.9, ambiguo=True)
BETIM = Municipio("3106705", "Betim", -44.2, -19.97)
SB = Municipio("3157203", "Santa Bárbara", -43.4, -19.9, ambiguo=True)
UNIDADES = [
    Unidade("0000001", "UNIDADE BASICA DE SAUDE JARDIM MONTANHES", "3106200", -43.95, -19.89),
    Unidade("0000002", "UPA CENTRO SUL", "3106200", -43.93, -19.93),
    Unidade("0000003", "FARMACIA DE MINAS", "3118601", -44.05, -19.92),
    Unidade("0000004", "FARMACIA DE MINAS", "3106705", -44.19, -19.96),
    Unidade("0000005", "PSF PARA", "3131703", -43.2, -19.6),   # só palavra gramatical: fica de fora
    Unidade("0000006", "DIAGNOSTICO", "3126703", -43.8, -16.4),
    Unidade("0000007", "UBS CONTAGEM", "3118601", -44.06, -19.93),
    Unidade("0000008", "UBS", "3106200", -43.9, -19.9),
    Unidade("0000009", "HOSPITAL MUNICIPAL", "3106705", -44.2, -19.97),   # único em MG, mas genérico
]


def _gaz(ponto=None):
    return Gazetteer([BH, CONTAGEM, BETIM, SB], UNIDADES, ponto or (lambda lon, lat: None))


def _v(texto, **kw):
    v = vincular(tokens(texto), _gaz(kw.pop("ponto", None)), **kw)
    return None if v is None else (v.tipo, v.cd_municipio, v.cnes)


def test_entrada_da_unidade():
    assert entrada_unidade("UNIDADE BASICA DE SAUDE JARDIM MONTANHES") == (("jardim", "montanhes"), "ab")
    assert entrada_unidade("UPA CENTRO SUL") == (("upa", "centro", "sul"), "livre")
    assert entrada_unidade("DIAGNOSTICO") == (("diagnostico",), "tipo")
    assert entrada_unidade("UBS") is None and entrada_unidade("HOSPITAL") is None
    assert entrada_unidade("PSF PARA") is None and entrada_unidade("UBS II") is None


@pytest.mark.parametrize("texto", [
    "UBS Jardim Montanhês sem médico", "posto de saúde do Jardim Montanhes", "PSF Jardim Montanhês",
    "centro de saúde jardim montanhes"])
def test_tipo_de_atencao_basica_mais_nome(texto):
    assert _v(texto) == ("unidade", "3106200", "0000001")


def test_nome_sem_tipo_nao_identifica_a_unidade():
    assert _v("Moro no Jardim Montanhês e o SUS demora") is None
    assert _v("vou para o hospital amanhã") is None
    assert _v("procurar uma unidade de saúde para avaliação") is None   # "PSF PARA" não identifica


def test_nome_sem_tipo_no_cnes_precisa_de_um_tipo_antes():
    assert _v("O diagnóstico saiu rápido") is None
    assert _v("laboratório Diagnóstico atrasou o exame") == ("unidade", "3126703", "0000006")


def test_nome_que_ja_comeca_pelo_tipo_casa_inteiro():
    assert _v("A UPA Centro Sul está cheia") == ("unidade", "3106200", "0000002")


def test_nome_repetido_entre_municipios_exige_o_municipio():
    assert _v("Faltou remédio na Farmácia de Minas") is None
    assert _v("Faltou remédio na Farmácia de Minas de Betim") == ("unidade", "3106705", "0000004")


def test_nome_igual_a_municipio_nao_aceita_preposicao():
    assert _v("UBS Contagem lotada") == ("unidade", "3118601", "0000007")
    assert _v("posto de saúde de Contagem MG lotado") == ("municipio", "3118601", None)


def test_municipio_com_termo_de_servico():
    assert _v("A UPA de Betim está lotada") == ("municipio", "3106705", None)


def test_apelido_de_cidade():
    assert _v("UPAs de BH lotadas") == ("municipio", "3106200", None)


def test_municipio_sem_termo_de_servico_nao_vale():
    assert _v("Que dia bonito em Betim") is None


def test_municipio_ambiguo_so_vale_com_mg_ou_minas():
    assert _v("Fiz a contagem dos pacientes no hospital") is None
    assert _v("Hospital de Contagem MG sem médico") == ("municipio", "3118601", None)


def test_ambiguo_nao_impede_outro_municipio_valido_no_mesmo_texto():
    assert _v("Fiz a contagem: o hospital de Betim tem 3 médicos")[1] == "3106705"


def test_posicao_exata_tem_precedencia():
    assert _v("UPA Centro Sul", ponto=lambda lon, lat: "3106200", lon=-43.94, lat=-19.92) == (
        "exata", "3106200", "0000002")


def test_coordenada_fora_de_mg_cai_para_as_outras_regras():
    assert _v("UPA Centro Sul", lon=-46.6, lat=-23.5)[0] == "unidade"


def test_post_so_com_termo_nao_tem_vinculo():
    assert _v("O SUS precisa de mais verba") is None


# ------------------------------------------------------------------ idioma
@pytest.mark.parametrize(("texto", "esperado"), [
    ("Guardaron sus MG-34 bajo mantas y resistieron", "es"),
    ("¿Conocías este dato?", "es"),
    ("Não consegui vaga no posto", "pt"),
    ("A fila do SUS está enorme hoje", "pt"),
    ("This is the best hospital", "en"),
    ("kkkkk", None),
])
def test_idioma_provavel(texto, esperado):
    assert idioma_provavel(texto) == esperado


# ------------------------------------------------------------------ classes (P3) e emoções
@pytest.mark.parametrize(("c", "esperado"), [
    (0.05, "positivo"), (0.0499, "neutro"), (0.0, "neutro"), (-0.0499, "neutro"), (-0.05, "negativo")])
def test_limiares_do_vader(c, esperado):
    assert classe(c) == esperado


def test_polaridade_do_leia():
    assert polaridade("O atendimento na UPA foi ótimo, muito rápido!") > 0.05
    assert -1 <= polaridade("péssimo, horrível, um absurdo") < -0.05


@pytest.mark.parametrize("texto", ["Não gostei do atendimento", "não gostei", "Nao foi bom"])
def test_negacao_inverte(texto):
    assert polaridade(texto) <= -0.05


@pytest.mark.parametrize(("texto", "sinal"), [
    ("Fiquei 6 horas esperando, um descaso", -1), ("UPA superlotada", -1), ("Enfermeira atenciosa", 1)])
def test_lexico_de_saude(texto, sinal):
    assert polaridade(texto) * sinal >= 0.05


def test_polos_do_hourglass():
    assert polos_presentes(None) == []
    assert polos_presentes({"introspeccao": 0.3, "temperamento": -0.2, "atitude": 0.0}) == ["alegria", "raiva"]


# ------------------------------------------------------------------ processamento
AGORA = datetime(2026, 12, 14, 12, tzinfo=timezone.utc)


def _post(texto, dias=0):
    return Post("bluesky", "at://x/1", "https://bsky.app/x", "@x", texto, AGORA - timedelta(days=dias))


def test_post_fora_da_janela_de_7_dias():
    assert processar(_post("A UPA de Betim está lotada", dias=8), _gaz(), AGORA) == "fora_janela"


def test_post_sem_vinculo():
    assert processar(_post("O SUS é bom"), _gaz(), AGORA) == "sem_vinculo"


def test_post_em_outra_lingua():
    assert processar(_post("Guardaron sus vacunas en el hospital de Betim y los médicos"), _gaz(), AGORA) == (
        "outro_idioma")


def test_comentario_herda_o_vinculo_do_video():
    p = Post("youtube", "comentario:1", "u", "Maria", "Que absurdo, 6 horas esperando atendimento", AGORA,
             contexto="UPA de Betim lotada\nReportagem")
    r = processar(p, _gaz(), AGORA)
    assert (r.vinculo.tipo, r.vinculo.cd_municipio, r.termos) == ("municipio", "3106705", ["UPA"])
    assert r.classe == "negativo"


def test_post_processado():
    r = processar(_post("A UPA de Betim está ótima, atendimento rápido"), _gaz(), AGORA)
    assert r.termos == ["UPA"] and r.categorias == ["urgencia"]
    assert r.classe == "positivo" and r.vinculo.tipo == "municipio"


# ------------------------------------------------------------------ lista de ambíguos
def test_lista_de_ambiguos_bem_formada():
    with AMBIGUOS_CSV.open(encoding="utf-8") as f:
        linhas = list(csv.DictReader(f))
    assert all(len(l["cd"]) == 7 and l["cd"].startswith("31") for l in linhas)
    assert len({l["cd"] for l in linhas}) == len(linhas) == len(municipios_ambiguos())
    assert all(l["motivo"].split(":")[0] in {"outra_uf", "palavra_comum", "nome_de_pessoa", "outro_lugar"}
               for l in linhas)


# ------------------------------------------------------------------ plurais (P1) e NRC (P5)
def test_plural_casa_como_o_termo_no_singular():
    assert encontrar_termos(tokens("As UPAs e os postos de saúde de Betim, vacinas em falta")) == [
        ("UPA", "urgencia"), ("posto de saúde", "geral"), ("vacina", "vacinacao")]


def test_leitura_do_nrc_e_eixos_do_hourglass():
    from etl.sentimentos.emocoes import escores, ler_nrc
    tsv = [
        "English Word\tanger\tanticipation\tdisgust\tfear\tjoy\tnegative\tpositive\tsadness\tsurprise\ttrust\tPortuguese Word",
        "angry\t1\t0\t0\t0\t0\t1\t0\t0\t0\t0\traiva",
        "happy\t0\t1\t0\t0\t1\t0\t1\t0\t0\t1\tfeliz",
        "glad\t0\t0\t0\t0\t1\t0\t1\t0\t0\t0\tfeliz",
        "fearful\t0\t0\t0\t1\t0\t1\t0\t0\t0\t0\tcom medo",
    ]
    lex = ler_nrc(tsv)
    assert lex == {"raiva": frozenset({"anger"}), "feliz": frozenset({"anticipation", "joy", "trust"})}
    e = escores(tokens("Feliz com o atendimento, mas com raiva da fila"), lex)
    assert e == {"introspeccao": 1.0, "temperamento": 0.0, "atitude": 1.0, "sensibilidade": 1.0}
    assert polos_presentes(e) == ["alegria", "agrado", "entusiasmo"]


def test_palavras_do_assunto_nao_contam_como_emocao():
    from etl.sentimentos.emocoes import escores
    from etl.sentimentos.sentimento import palavras_do_assunto
    lex = {"hospital": frozenset({"fear", "trust"}), "medo": frozenset({"fear"})}
    assert {"hospital", "hospitais", "upa", "vacina", "exame"} <= palavras_do_assunto()
    assert "de" not in palavras_do_assunto()
    e = escores(tokens("Fiquei com medo no hospital"), lex, palavras_do_assunto())
    assert e["sensibilidade"] == -1.0 and e["temperamento"] == 0.0


@pytest.mark.parametrize("texto", [
    "Homem atingido por raio em Betim. A vítima foi socorrida pelo SAMU.",
    "Acidente horrível em Betim mobiliza o SAMU",
    "Acidentado foi encaminhado ao hospital de Betim",
    "Vítima recebeu atendimento do SAMU em Betim",
    "O SAMU de Betim socorreu as vítimas. O jogo foi ótimo.",
])
def test_mencao_incidental(texto):
    assert processar(_post(texto), _gaz(), AGORA) == "sem_relevancia"


@pytest.mark.parametrize("texto", [
    "SAMU de Betim demorou duas horas para chegar",
    "Excelente atendimento na UPA de Betim",
    "Hospital de Betim está sem medicamentos",
    "Faltam médicos na UBS de Betim",
    "Hospital de Betim sem rampas",
    "UBS fechada em Betim",
    "O SAMU foi muito rápido em Betim",
    "Fui mal atendida na UPA de Betim",
])
def test_relato_sobre_o_servico(texto):
    assert not isinstance(processar(_post(texto), _gaz(), AGORA), str)


def test_acidente_nao_define_polaridade_do_atendimento():
    relato = "Excelente atendimento do SAMU em Betim"
    r = processar(_post("Acidente terrível com mortes. " + relato), _gaz(), AGORA)
    assert r.polaridade == polaridade(relato)


def test_comentario_nao_herda_avaliacao_do_video():
    p = Post("youtube", "comentario:2", "u", "Maria", "Que absurdo", AGORA, contexto="UPA de Betim lotada")
    assert processar(p, _gaz(), AGORA) == "sem_relevancia"


# ------------------------------------------------------------------ revisão de 2026-12-31
@pytest.mark.parametrize("texto", [
    "A noticia que eu estava mais esperando, posso ficar tranquilo agora",
    "😂😂 recarnacao 😂 kk e falar com olho fechado 😅😂",
    "Antes ele dizia que não chegou a ver nada. Que só ouviu o relato de um médico amigo dele",
    "O povo de MG está mais preocupado com outras coisas do que com infraestrutura",
    "Que absurdo, 6 horas esperando",
])
def test_comentario_precisa_falar_do_servico(texto):
    p = Post("youtube", "comentario:3", "u", "Maria", texto, AGORA, contexto="UPA de Betim lotada")
    assert processar(p, _gaz(), AGORA) == "sem_relevancia"


def test_nome_generico_exige_o_municipio_mesmo_unico_em_mg():
    assert nome_generico("HOSPITAL MUNICIPAL") and nome_generico("SANTA CASA DE MISERICORDIA")
    assert not nome_generico("HOSPITAL JULIA KUBITSCHEK") and not nome_generico("FARMACIA DE MINAS")
    assert _v("Atrasos no Hospital Municipal de NH") is None
    assert _v("Hospital Municipal de Betim está lotado") == ("unidade", "3106705", "0000009")


@pytest.mark.parametrize("texto", [
    "Anexos 2 e 3 do Hospital Municipal de NH: atrasos e previsões não confirmadas",
    "Médico nenhum atendendo ontem",
    "Cheguei no posto e não tinha médico, sem médico de novo",
    "Consulta cancelada de novo no pronto-socorro",
])
def test_reclamacoes_saem_negativas(texto):
    assert polaridade(texto) <= -0.05


@pytest.mark.parametrize("texto", ["Pronto-socorro de Betim", "Farmácia popular", "Hospital Municipal de NH",
                                   "Timóteo: UBSs fechadas no Natal", "não é um total oficial fechado"])
def test_nomes_dos_servicos_nao_tem_valencia(texto):
    assert polaridade(texto) == 0


def test_relato_sem_termo_mas_com_palavra_de_atendimento():
    r = processar(_post("Meu médico de recesso. Médico nenhum atendendo ontem. Caps fechado em Betim"), _gaz(), AGORA)
    assert not isinstance(r, str) and r.classe == "negativo"
