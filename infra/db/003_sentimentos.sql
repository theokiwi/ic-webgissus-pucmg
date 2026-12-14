-- Mapa de sentimentos (ADR 0012). Escrito pela coleta diária (pipelines/etl/sentimentos), não pelo ETL do CNES.
-- `pnpm banco:publicar` NÃO copia o schema `sentimentos`: os dados vivem só no banco onde a coleta roda.
-- Sem FK para municipio/estabelecimento: o publicar faz DROP/CREATE dessas tabelas (pg_restore --clean).

CREATE SCHEMA IF NOT EXISTS sentimentos;

-- Posts públicos com vínculo em MG. Retenção: 7 dias (apagados ao fim de cada coleta).
CREATE TABLE IF NOT EXISTS sentimentos.post (
  rede          text        NOT NULL CHECK (rede IN ('bluesky', 'mastodon', 'youtube', 'reddit')),
  id_externo    text        NOT NULL,              -- URI/ID na rede (dedup)
  url           text        NOT NULL,
  autor         text,                              -- @ ou nome exibido
  texto         text        NOT NULL,
  criado_em     timestamptz NOT NULL,
  coletado_em   timestamptz NOT NULL DEFAULT now(),
  termos        text[]      NOT NULL,              -- termos de serviço encontrados (P1)
  categorias    text[]      NOT NULL,              -- categorias desses termos (ADR 0003 + 'geral')
  polaridade    real        NOT NULL CHECK (polaridade BETWEEN -1 AND 1),
  classe        text        NOT NULL CHECK (classe IN ('positivo', 'neutro', 'negativo')),
  emocoes       jsonb,                             -- eixos do Hourglass, -1..1 (nulo até o léxico P5)
  tipo_posicao  text        NOT NULL CHECK (tipo_posicao IN ('exata', 'unidade', 'municipio')),
  cd_municipio  char(7)     NOT NULL,
  cnes          char(7),
  geom          geometry(Point, 4326) NOT NULL,
  PRIMARY KEY (rede, id_externo)
);
-- Registros anteriores ao filtro ficam ocultos até o expurgo normal.
ALTER TABLE sentimentos.post ADD COLUMN IF NOT EXISTS relevante boolean NOT NULL DEFAULT true;
CREATE INDEX IF NOT EXISTS post_criado_em_idx ON sentimentos.post (criado_em);
CREATE INDEX IF NOT EXISTS post_municipio_idx ON sentimentos.post (cd_municipio);
CREATE INDEX IF NOT EXISTS post_geom_idx ON sentimentos.post USING gist (geom);

-- Agregados anônimos por dia (fuso de Brasília), sem prazo. Somados só quando o post entra pela primeira vez.
CREATE TABLE IF NOT EXISTS sentimentos.agregado_dia (
  dia              date    NOT NULL,
  cd_municipio     char(7) NOT NULL,
  cnes             char(7),                        -- nulo: post ligado ao município, não a uma unidade
  rede             text    NOT NULL,
  n                integer NOT NULL DEFAULT 0,
  n_positivo       integer NOT NULL DEFAULT 0,
  n_neutro         integer NOT NULL DEFAULT 0,
  n_negativo       integer NOT NULL DEFAULT 0,
  soma_polaridade  double precision NOT NULL DEFAULT 0,
  alegria          integer NOT NULL DEFAULT 0,
  tristeza         integer NOT NULL DEFAULT 0,
  calma            integer NOT NULL DEFAULT 0,
  raiva            integer NOT NULL DEFAULT 0,
  agrado           integer NOT NULL DEFAULT 0,
  aversao          integer NOT NULL DEFAULT 0,
  entusiasmo       integer NOT NULL DEFAULT 0,
  medo             integer NOT NULL DEFAULT 0,
  CONSTRAINT agregado_dia_chave UNIQUE NULLS NOT DISTINCT (dia, cd_municipio, cnes, rede)
);
CREATE INDEX IF NOT EXISTS agregado_dia_dia_idx ON sentimentos.agregado_dia (dia);

-- Uma linha por rede em cada execução da coleta.
CREATE TABLE IF NOT EXISTS sentimentos.coleta (
  id            serial      PRIMARY KEY,
  rede          text        NOT NULL,
  iniciada_em   timestamptz NOT NULL,
  terminada_em  timestamptz NOT NULL DEFAULT now(),
  desde         timestamptz NOT NULL,              -- início da janela consultada
  ok            boolean     NOT NULL,
  lidos         integer     NOT NULL DEFAULT 0,
  novos         integer     NOT NULL DEFAULT 0,
  sem_vinculo   integer     NOT NULL DEFAULT 0,
  fora_janela   integer     NOT NULL DEFAULT 0,
  outro_idioma  integer     NOT NULL DEFAULT 0,
  detalhes      jsonb       NOT NULL DEFAULT '{}'::jsonb   -- erro, consultas, pulada por falta de credencial…
);
