# 0012 · Mapa de sentimentos: o que se diz nas redes sobre as unidades e serviços do SUS

**Status:** aceito · 2026-12-14. As propostas P1–P5 foram aprovadas pelo autor no mesmo dia.

## Contexto
A referência é o AllOverTheMap Social Media (alloverthemap.online/socialmedia). O usuário escolhe um lugar, um raio e termos opcionais. O site mostra no mapa os posts públicos próximos, com:
- polaridade de -1 a +1, calculada com VADER + LeIA;
- 8 emoções no modelo Hourglass;
- gráfico de posts por dia, CSV e link compartilhável.

As fontes gratuitas da referência são Bluesky, Mastodon, Flickr, Wikimedia Commons e iNaturalist. X, YouTube, TikTok e Instagram ficam num plano pago. O caso de uso dela são as eleições.

Aqui o foco é outro: o que as pessoas dizem sobre as **unidades de saúde do universo do ADR 0003** e sobre os **serviços do SUS** em Minas Gerais.

## Decisões do autor
- **Fontes da primeira versão:**
  - Bluesky e Mastodon, as redes de texto da referência;
  - comentários do YouTube, dentro da cota gratuita;
  - Reddit.

  Flickr, Wikimedia Commons e iNaturalist ficam de fora, porque são redes de fotos e de biodiversidade.
- **Vínculo do post com o mapa: os quatro critérios valem.**
  - nome da unidade (CNES);
  - termo de serviço + município de MG;
  - geolocalização do post;
  - termos digitados pelo usuário.
- **Coleta periódica, diária.** Os posts ficam no banco. A busca do usuário consulta o que já foi coletado, não as redes ao vivo.
- **Retenção:** texto, link e @ do autor ficam **7 dias**. Depois disso ficam só os **agregados anônimos** (contagens e sentimento por dia, município, unidade e rede), sem prazo, para a série histórica.
- **Sentimento:** léxico **VADER + LeIA**, o mesmo da referência.
- **Interface da primeira versão:**
  - mapa de pontos e lista de posts;
  - coroplético por município;
  - 8 emoções (Hourglass);
  - gráfico de posts por dia, CSV e link compartilhável.

  A comparação "o que você pensa?" (verde/vermelho) da referência não entra. A cor indica o sentimento do post.
- **Lista de termos de serviço:** o agente propõe e o autor aprova (ver abaixo).

## Decisões técnicas

### Coleta (`pipelines/etl/sentimentos/`)
Um job Python em Docker (ADR 0002) roda **uma vez por dia** no GitHub Actions (`schedule`), com o mesmo container de `pipelines/run.sh`. Ele grava direto no Neon. Também dá para rodar à mão: `pipelines/run.sh etl/sentimentos/coletar.py`.

Cada coletor busca pelos **termos de serviço** e pelos termos gerais (ex.: "SUS"), só em português. O vínculo com município e unidade é feito depois, localmente, no texto. Buscar pelo nome de cada uma das ~16,7 mil unidades estouraria qualquer cota.

| Rede | Endpoint | Credencial | Limite que importa |
|---|---|---|---|
| Bluesky | `app.bsky.feed.searchPosts` (`lang=pt`, `since` = última coleta) | conta de serviço com senha de app (`BLUESKY_HANDLE`, `BLUESKY_APP_PASSWORD`). A AppView pública tem respondido 403 na paginação da busca | limites generosos; sem custo |
| Mastodon | `GET /api/v2/search?type=statuses` em instâncias brasileiras (lista em configuração) + timelines públicas de hashtag | token de leitura por instância. A busca de texto exige login e depende de cada instância ter ElasticSearch | por instância; sem custo |
| YouTube | `search.list` (vídeos com `relevanceLanguage=pt`, `regionCode=BR`, `publishedAfter`) + `commentThreads.list` | `YOUTUBE_API_KEY` | **100 `search.list` por dia** (cota própria) e 10.000 unidades por dia para o resto (1 unidade por chamada). Analisa título, descrição e comentários |
| Reddit | busca OAuth (`/search`, `restrict_sr` em subreddits de MG e do Brasil) | app aprovado (`REDDIT_CLIENT_ID`, `REDDIT_CLIENT_SECRET`) | 100 req/min. **Exige aprovação prévia** (ver Riscos) |

- Cada coletor só roda se a credencial dele existir. Sem credencial, a rede é pulada e o relatório da coleta registra isso.
- As 100 buscas diárias do YouTube são distribuídas entre os termos, em rodízio. Termos com município ("UPA Contagem") alternam entre os municípios mais populosos.
- Deduplicação por `(rede, id_externo)`.

### Vínculo e posição
Cada post recebe **um** tipo de posição, igual à legenda da referência:

| Tipo | Origem | Ponto no mapa |
|---|---|---|
| `exata` | coordenada do post dentro de MG | a coordenada |
| `unidade` | o texto cita o nome de uma unidade do universo | a coordenada da unidade (CNES) |
| `municipio` | o texto cita um termo de serviço e um município de MG | o centroide (ponto interior) do município |

Um post sem nenhum vínculo com MG não é gravado. A ordem de precedência e o tratamento de nomes ambíguos estão nas propostas abaixo.

Os **termos digitados** pelo usuário filtram os posts já coletados, por busca de texto no banco. Eles não disparam coleta nova.

### Sentimento e emoções
- **Polaridade:** VADER com o léxico **LeIA** (adaptação do VADER ao português, licença MIT), em Python, dentro do job de coleta. O score `compound` vai de -1 a +1. O texto é normalizado antes: URLs, menções e hashtags viram tokens neutros.
- **Emoções:** 4 eixos do Hourglass, cada um com um polo positivo e um negativo:

  | Eixo | Polo positivo | Polo negativo |
  |---|---|---|
  | introspecção | alegria | tristeza |
  | temperamento | calma | raiva |
  | atitude | agrado | aversão |
  | sensibilidade | entusiasmo | medo |

  O léxico de emoções está em proposta (abaixo).
- A regra de classificação, os limiares e o vínculo ficam em `pipelines/etl/sentimentos/`, com testes (pytest). O front e a API só leem o resultado.

### Armazenamento
Um schema próprio, `sentimentos`, no mesmo Postgres:
- `sentimentos.post`: rede, `id_externo`, url, autor, texto, `criado_em`, `coletado_em`, polaridade, classe, emoções (`jsonb`), `tipo_posicao`, `co_cnes` (pode ser nulo), `municipio_ibge` (7 dígitos), `geom`.
- `sentimentos.agregado_dia`: dia, `municipio_ibge`, `co_cnes` (pode ser nulo), rede, n, n_positivo, n_neutro, n_negativo, soma da polaridade, contagens por emoção.
- `sentimentos.coleta`: log de cada execução (por rede: posts lidos, gravados, sem vínculo, erros).
- **Expurgo:** ao fim de cada coleta, os agregados do dia são recalculados e os posts com mais de 7 dias são apagados (`DELETE`). Os agregados ficam.
- **Atenção ao `pnpm banco:publicar`:** hoje ele faz `pg_restore --clean` do banco local no Neon. Ele passa a **excluir o schema `sentimentos`**, que só existe em produção e é alimentado pela coleta. Sem isso, cada publicação do CNES apagaria a coleta.

### API (`apps/api/src/sentimentos/`)
- `GET /api/sentimentos/posts?municipio|lat,lon,raio&termos&redes&dias`: posts (até 7 dias) com posição, polaridade e emoções.
- `GET /api/sentimentos/municipios?dias&redes`: agregado por município, para o coroplético.
- `GET /api/sentimentos/serie?municipio|lat,lon,raio&redes&dias`: posts por dia, por tipo de posição.
- O CSV é gerado no navegador a partir da resposta de `posts`.

### Web
- Rota própria **`/sentimentos`**, como na referência. Ela reaproveita a busca por lugar (ADR 0008), o raio de proximidade e as camadas de municípios.
- O link compartilhável guarda tudo na URL: `?e=<ibge7>&raio=&termos=&redes=&dias=`.
- O aviso fixo diz que ironia e sarcasmo enganam o léxico e que são só posts públicos dos últimos 7 dias.
- A branch do 3D (`feat/visualizacao-3d-dados-geograficos`, ADR 0011) troca o mapa por um `ControladorMapa`. Quando as duas branches se encontrarem, `/sentimentos` passa a usar essa interface.

## Regras propostas pelo agente e aprovadas pelo autor (P1–P5)

**P1. Termos de serviço**, organizados pelas categorias do ADR 0003. A busca não diferencia maiúsculas nem acentos, e casa palavras inteiras.

| Categoria | Termos |
|---|---|
| Geral | SUS, "pelo SUS", "fila do SUS", "posto de saúde", "secretaria de saúde" |
| Atenção básica | UBS, "unidade básica", "centro de saúde", postinho, PSF, "saúde da família", "agente de saúde" |
| Urgência | UPA, "pronto atendimento", "pronto-socorro", SAMU |
| Hospital | hospital, "santa casa", maternidade, "hospital regional" |
| Laboratório/exames | "exame pelo SUS", "marcar exame", "laboratório municipal" |
| Especialidades | policlínica, "centro de especialidades", "consulta com especialista", "fila de especialista" |
| Saúde mental | CAPS, "CAPS AD", CAPSi |
| Farmácia | "Farmácia de Minas", "farmácia popular", "remédio do SUS", "farmácia da UBS" |
| Vacinação | vacina, vacinação, "sala de vacina", "campanha de vacinação" |
| Hemocentro | Hemominas, hemocentro, "doar sangue" |
| Academia da Saúde | "academia da saúde" |

**P2. Regras de vínculo:**
- **Ordem de precedência:** `exata` > `unidade` > `municipio`.
- **Nome da unidade:** ~~casa o nome fantasia do CNES normalizado (sem acento, sem prefixos como "UNIDADE BASICA DE SAUDE")~~ **substituído pela revisão "tipo + nome" (ver abaixo).** Nomes genéricos que se repetem entre municípios (ex.: "UBS Centro", "Hospital Municipal") só valem se o post também citar o município da unidade.
- **Município:** o nome aparece como palavra inteira. Nomes ambíguos só valem com "MG", "Minas" ou o nome de uma unidade junto. São ambíguos os nomes que são palavras comuns (ex.: Campanha, Esperança, Dores) ou que se repetem em outra UF (ex.: Santa Luzia, Bonito). A lista sai do IBGE e é revisada à mão.
- **Post que cita termo de serviço sem município nem unidade:** não é gravado.

**P3. Classes de polaridade:** positivo se `compound` ≥ 0,05, negativo se ≤ -0,05, neutro entre os dois. São os limiares padrão do VADER.

**P4. Coroplético:** sentimento médio dos últimos 30 dias, a partir dos agregados. O município só recebe cor com **pelo menos 5 posts** no período. Com menos, fica cinza ("poucos posts").

**P5. Léxico de emoções:**
- **Escolhido pelo autor (revisão abaixo): NRC EmoLex.**
- ~~Preferida~~: SenticNet, que já é construído sobre os eixos do Hourglass. Falta confirmar se há versão em português e se a licença permite uso acadêmico com exibição pública.
- **Alternativa:** NRC EmoLex, que tem versão em português e é gratuito para pesquisa, com as 8 emoções de Plutchik mapeadas para os 4 eixos:

  | Eixo | Positivo (Plutchik) | Negativo (Plutchik) |
  |---|---|---|
  | introspecção | alegria ← joy | tristeza ← sadness |
  | temperamento | calma ← trust | raiva ← anger |
  | atitude | agrado ← trust + joy | aversão ← disgust |
  | sensibilidade | entusiasmo ← anticipation | medo ← fear |

  Nesse mapeamento, surprise fica de fora.

## Revisão de 2026-12-14 (depois da primeira coleta simulada)
A simulação com posts reais mostrou que a P2, como aprovada, ligava **100% dos posts** a unidades erradas. Sem o prefixo, 942 nomes do CNES ficam com uma palavra só e casam sozinhos ("PSF PARA" → "para", "UBS BRASIL" → "brasil", "PSF 19" → "19"). Outros 106 ficam iguais a nomes de municípios. O autor decidiu:

| Ponto | Decisão do autor |
|---|---|
| Nome da unidade | **Tipo + nome.** O post precisa citar um tipo junto do nome. Para nomes de atenção básica, qualquer tipo equivalente vale (UBS, PSF, ESF, USF, posto de saúde, centro de saúde, unidade básica, saúde da família…), com "do/da/de/dos/das" opcional no meio. Nomes que já começam por outro tipo (UPA X, Hospital X, Santa Casa X) casam inteiros. Nomes sem tipo ("DIAGNOSTICO") precisam de um tipo antes |
| Comentários do YouTube | Sem vínculo próprio, **herdam o vínculo do vídeo** (unidade ou município) |
| Plural dos termos (P1) | Casa e conta como o termo no singular. A lista é explícita, em `termos.py` (`PLURAIS`) |
| Apelidos de cidades | BH, JF, Moc e Udi contam como Belo Horizonte, Juiz de Fora, Montes Claros e Uberlândia, como nomes não ambíguos |
| Negação | Corrigida. O LeIA traz "nao" e "dificilmente" no léxico de valência, e o VADER só inverte a palavra seguinte quando o negador **não** está no léxico, então "Não gostei" saía positivo. Os negadores saem do léxico de valência |
| Léxico de saúde | Palavras de reclamação e de elogio que faltam no LeIA (descaso, lotado, sucateado, humanizado, femininos ausentes…) com notas propostas pelo agente, em `lexico_saude.tsv`, **para revisão do autor** |
| Emoções (P5) | **NRC EmoLex** com o mapeamento da P5. O repositório é público e a licença do NRC não permite redistribuir, então o arquivo não é versionado: fica em `data/raw/lexicos/` e, no GitHub Actions, é baixado a cada execução (variável `NRC_EMOLEX_URL`). Sem o arquivo, as emoções ficam nulas |

Decisões técnicas da mesma revisão:
- **Filtro de idioma.** O YouTube devolve vídeos em espanhol para "SUS MG" ("sus" = "seus"). Vídeos com idioma declarado diferente de português, e textos reconhecidos como espanhol ou inglês por palavras-marca, ficam de fora (`outro_idioma` no log da coleta).
- **Nome que não identifica.** Um nome que, sem o tipo, só tem palavras gramaticais ("PSF PARA", "UBS II") não casa: "unidade de saúde para avaliação" não é o PSF Pará.
- **Unidade com nome de município.** Quando o nome sem o tipo é igual ao de um município de MG, o nome não aceita preposição: "UBS Contagem" é a unidade, "posto de saúde de Contagem" é o município.
- **Mastodon.** A busca de texto usa uma conta no **mastodon.social**, que é a instância com maior visão da federação e tem cadastro aberto. As instâncias brasileiras têm de 90 a 350 usuários ativos por mês. As hashtags são lidas sem conta no mastodon.social, no mastodon.com.br e no bolha.us. Instância fora do ar é pulada, e isso fica registrado na coleta.

- **Emoções sem as palavras do assunto.** No NRC, "hospital" carrega medo, tristeza e confiança; "remédio" carrega alegria. Como essas palavras estão em quase todo post, as palavras dos termos de serviço (P1) e dos tipos de unidade não contam como emoção. *A confirmar pelo autor.*
- **Crédito do NRC.** Os termos de uso exigem crédito na página da aplicação: "This application makes use of the NRC Emotion Lexicon, created by Saif M. Mohammad and Peter D. Turney at the National Research Council Canada", com link para a página do léxico.

Limitação conhecida: nome de unidade único em MG mas comum no país ("Santa Casa de Caridade") casa mesmo quando o post fala de outro estado.

## Custo das grandes redes (consulta de dez/2026, para decisão futura)

| Rede | Acesso a posts públicos por busca | Custo |
|---|---|---|
| **X (Twitter)** | Pay-per-use desde fev/2026, sem plano gratuito. Basic e Pro ficaram só para assinantes antigos | **US$ 0,005 por post lido**, com créditos pré-pagos. 1.000 posts/dia ≈ US$ 150/mês; 10.000/dia ≈ US$ 1.500/mês. Acima de 3 milhões de leituras por ciclo (US$ 15 mil), só com contrato Enterprise, sem preço público |
| **YouTube** | Data API v3 | **Gratuito.** 10.000 unidades/dia + 100 `search.list`/dia. Cota extra mediante auditoria de conformidade, sem cobrança. Já entra nesta versão |
| **Instagram** | Graph API: só busca por hashtag, com conta Business, App Review ("Instagram Public Content Access") e no máximo 30 hashtags distintas a cada 7 dias. Não busca por texto nem por local | A API é gratuita, mas não cobre o caso de uso |
| **Facebook** | A Graph API não busca posts públicos. Há acesso a páginas com App Review | Gratuito, mas não cobre o caso de uso |
| **Facebook + Instagram (pesquisa)** | Meta Content Library, para pesquisadores acadêmicos, com aprovação | A Meta não cobra. O ambiente SOMAR/ICPSR cobra **US$ 1.000 de implantação + US$ 371/mês por equipe** (2026). Os dados ficam num ambiente seguro, o que serve para análise, mas não para alimentar um mapa público |
| **TikTok** | Research API, só para pesquisa acadêmica sem fins comerciais (Brasil é elegível) | **Gratuito.** 1.000 requisições/dia (até 100 mil registros). Aprovação em cerca de 4 semanas, obrigação de atualizar e apagar os dados e restrições para republicar o conteúdo |

Raspadores comerciais (Apify e afins) cobram por registro e, em geral, violam os termos das redes. Não são recomendados.

## Riscos e pendências
- **Reddit:**
  - desde a Responsible Builder Policy (nov/2025), o acesso novo à Data API exige pedido e aprovação;
  - fontes de terceiros relatam o fim dos pedidos públicos em out/2026 e o desligamento de apps não registrados a partir de jan/2027.

  O coletor fica pronto, mas só roda se a aprovação sair. Se não sair, o Reddit sai das fontes.
- **Bluesky e Mastodon:** contas criadas pelo autor em 2026-12-14 (Bluesky `@webgissus.bsky.social`; Mastodon no mastodon.social, app só com `read:search` e `read:statuses`). As credenciais ficam no `.env` e nos segredos do GitHub, nunca no repositório.
- **YouTube:** projeto `webgis-sus-mg-sentimentos` no Google Cloud, com a chave restrita à YouTube Data API v3.
- **Ironia e sarcasmo** enganam o léxico (limitação conhecida, avisada na interface).
- **LGPD:** são posts públicos, retidos por 7 dias, com finalidade de pesquisa. O aviso de privacidade da página precisa dizer isso. Post apagado pelo autor pode continuar visível por até 7 dias.

## Consequências
- Primeiro dado do projeto que é escrito em produção por um job agendado, e não pelo ETL local + `banco:publicar`.
- Novos segredos: credenciais das redes nas variáveis do GitHub Actions, e `DATABASE_URL` do Neon lá também.
- O Neon Free (0,5 GB) comporta 7 dias de posts e agregados diários com folga. A estimativa é de alguns milhares de posts por dia.

## Revisão de 14/12/2026 — relevância para o atendimento

Após o vínculo geográfico, o ETL procura indícios de acesso, espera, recursos, infraestrutura ou avaliação
do serviço na frase que menciona a saúde ou em frase vizinha. A unidade identificada ou o vídeo podem
fornecer o contexto de saúde, mas a evidência precisa estar no comentário. Uma simples menção ao resgate
pelo SAMU fica fora. Polaridade e emoções usam os trechos selecionados. A lista mantém o texto original.

São regras lexicais auditáveis em `relevancia.py`. Podem perder relatos implícitos e confundir assuntos na
mesma frase. Os resultados não medem satisfação da população. A coleta registra `sem_relevancia` em
`coleta.detalhes`. A revisão dos registros anteriores oculta menções incidentais e desconta suas contribuições
dos agregados uma única vez. O expurgo segue em sete dias. Dados já anonimizados não podem ser revistos.

## Atualização (2026-12-29) — coleta só na Fly

A coleta deixou o GitHub Actions e o Neon e roda uma vez por dia na Fly (ADR 0013). Uma instância do Mastodon fora do ar não derruba mais a coleta das outras. As contas, com fórmulas, limitações e formas de saná-las, estão em `docs/calculos/calculos.pdf`.

## Revisão (2026-12-31): marcações incorretas

O autor relatou posts marcados de forma incorreta. Dos 16 posts guardados, 9 não falavam do serviço ou estavam no lugar errado, e a polaridade de vários saía positiva em reclamações. Decisões do autor:

| Ponto | Decisão |
|---|---|
| Relevância de comentários | O vídeo deixa de bastar como contexto. Uma frase entra se citar um termo de serviço (P1) nela ou numa vizinha, ou uma palavra de atendimento (médico, enfermeiro, atendimento, consulta, plantão, remédio, exame, leito…) nela mesma. Perde relatos implícitos ("fiquei 6 horas esperando") |
| Nomes genéricos de unidade | Nome que, sem o tipo, só tem qualificadores ("municipal", "regional", "de misericórdia", "geral"…) só liga à unidade com o município dela citado, mesmo se for único em MG. "Hospital Municipal de NH" (Novo Hamburgo, RS) caía em Governador Valadares |
| Léxico de saúde | Novas entradas negativas (atrasado, cancelado, "sem médico", "médico nenhum", "ninguém atendendo", "sem atendimento", "sem previsão"…) e expressões de mais de uma palavra. Valor 0 tira a palavra do léxico ("nh", "anexo": artefatos da tradução do LeIA). **Lista para revisão do autor** |
| Reprocessar | Os posts dos últimos 7 dias foram reprocessados (`etl/sentimentos/reprocessar.py --aplicar`) e os agregados corrigidos na mesma transação |

Decisões técnicas da mesma revisão:
- **Palavras do assunto sem valência.** O LeIA dá nota positiva a "pronto" (+1,5) e "socorro" (+1,7), de pronto-socorro, e a "popular" (+1,8), de farmácia popular. Como na P5 para as emoções, as palavras dos termos de serviço e dos tipos de unidade saem do léxico de valência.
- **Expressões não são invertidas pela negação.** Elas já trazem a negação: "não tinha médico, sem médico de novo" saía positivo porque o "não" invertia "sem médico".
- **"Fechado" sem valência.** Conta para a relevância, mas não para a polaridade: aparece em avisos de feriado ("UBSs fechadas no Natal") e em "total oficial fechado".
- **Limitação:** avisos de funcionamento com "sem atendimento" ("sem atendimento presencial no feriado") saem negativos.
