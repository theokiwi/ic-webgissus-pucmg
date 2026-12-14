# pipelines

ETL em Python (ADR 0002). Sempre executado em Docker.

```
pipelines/run.sh spike/explorar_cnes.py 202609   # roda um script
pipelines/test.sh                                # pytest
pipelines/run.sh etl/carga.py 202609             # ETL completo: baixa o que falta, carrega o PostGIS e gera os tiles
```

## Carga de produção (`etl/carga.py`)

Pré-requisito: PostGIS no ar (`pnpm db:up`). `DATABASE_URL` é opcional
(padrão `postgres://webgissus:webgissus_dev@127.0.0.1:5432/webgissus`).

1. `baixar.py` (chamado pela carga; idempotente) baixa o que falta e grava as URLs em `data/raw/fontes.json`.
2. DuckDB filtra MG; `transformacoes.py` tem as regras puras (testadas); `classificacao.py` tem as categorias.
3. Uma única transação: aplica `infra/db/001_schema.sql`, `TRUNCATE ... CASCADE` das tabelas de dados e `COPY`.
   Falha com rollback e exit 1 se municípios != 853, regiões != 89, macros != 16 ou universo < 10.000.
   Grava uma linha em `carga` (fontes + relatório JSON).
4. Relatório legível: `docs/qualidade/carga-AAAAMM.md`.
5. Tiles (tippecanoe, instalado no Dockerfile) em `data/processed/tiles/`: `municipios.pmtiles`
   (camada `municipios`), `regioes.pmtiles` (camadas `regioes` e `macros`), `setores.pmtiles` (camada `setores`, minzoom 9).

Notas de dados: SIDRA 4714 (v93 população, v6318 área) para o Censo 2022 por município; população por setor =
`v0001` (total de pessoas) do agregado "básico" (a soma bate com a dos municípios); flags de serviço do CNES:
`'1'` = sim, `'2'` = não; horários do CNES truncados/ambíguos (`08:0`, `00:8`) são descartados e contados no relatório.

## Mapa de sentimentos (`etl/sentimentos/`, ADR 0012)

Coleta diária de posts públicos (Bluesky, Mastodon, YouTube, Reddit) sobre unidades e serviços do SUS-MG.
Roda no GitHub Actions (`.github/workflows/coleta-sentimentos.yml`) e grava direto no Neon, no schema
`sentimentos` (`infra/db/003_sentimentos.sql`), que o `pnpm banco:publicar` não toca.

```
set -a; . ./.env; set +a                                              # credenciais (ver .env.example)
pipelines/run.sh etl/sentimentos/revisar.py                          # simula revisão dos posts existentes
pipelines/run.sh etl/sentimentos/revisar.py --aplicar                # aplica o schema e ajusta os agregados
pipelines/run.sh etl/sentimentos/coletar.py --simular                 # coleta e mostra, sem gravar
pipelines/run.sh etl/sentimentos/coletar.py --redes youtube,mastodon  # grava no DATABASE_URL
```

| Arquivo | Conteúdo |
|---|---|
| `termos.py` | termos de serviço (P1) e plurais |
| `relevancia.py` | seleção de trechos sobre atendimento antes da classificação |
| `vinculo.py` | regras de vínculo exata/unidade/município (P2 + revisão "tipo + nome") |
| `municipios_ambiguos.csv` | municípios cujo nome só vale com "MG"/"Minas" (IBGE + revisão manual) |
| `sentimento.py`, `lexico_saude.tsv` | polaridade LeIA com negação corrigida e léxico de saúde |
| `emocoes.py` | eixos do Hourglass pelo NRC EmoLex (arquivo em `data/raw/lexicos/`, não versionado) |
| `coletores/` | uma rede por arquivo: conversão (testada) + chamadas HTTP |
| `banco.py`, `coletar.py` | gravação (posts novos → agregados), expurgo de 7 dias, log em `sentimentos.coleta` |

Cota do YouTube: 100 `search.list` por dia; `--max-consultas-youtube N` limita em testes.

## Dados brutos esperados (não versionados)

| Arquivo | Origem |
|---|---|
| `data/raw/cnes/BASE_DE_DADOS_CNES_AAAAMM.ZIP` | `ftp://ftp.datasus.gov.br/cnes/` |
| `data/raw/territorio/*base_territorial*.zip` | `ftp://ftp.datasus.gov.br/territorio/tabelas/<ano>/` |
| `data/raw/ibge/censo2022_municipios_mg.json` | `https://apisidra.ibge.gov.br/values/t/4714/n6/in%20n3%2031/v/93,6318/p/2022` |
| `data/raw/ibge/MG_setores_CD2022.zip` | `https://geoftp.ibge.gov.br/organizacao_do_territorio/malhas_territoriais/malhas_de_setores_censitarios__divisoes_intramunicipais/censo_2022/setores/shp/UF/` |
| `data/raw/ibge/Agregados_por_setores_basico_BR_20260520.zip` | `https://ftp.ibge.gov.br/Censos/Censo_Demografico_2022/Agregados_por_Setores_Censitarios/Agregados_por_Setor_csv/` |
| `data/raw/ibge/MG_Municipios_2024.zip` | `https://geoftp.ibge.gov.br/organizacao_do_territorio/malhas_territoriais/malhas_municipais/municipio_2024/UFs/MG/` |

## Pastas

- `etl/` — código de produção (classificação, filtros, cargas).
- `spike/` — exploração descartável; resultados em `docs/spike/`.
- `tests/` — pytest.
