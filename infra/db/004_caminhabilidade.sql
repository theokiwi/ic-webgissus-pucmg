-- Caminhabilidade (ADR 0014): setores do Censo 2022 com o Entorno (faces de quadra) e vias/pontos de pedestre do OSM.
-- Escrito por pipelines/etl/caminhabilidade.py (recria o conteúdo a cada execução, numa transação);
-- lido por apps/api/src/caminhabilidade. Independe da competência do CNES.

CREATE TABLE IF NOT EXISTS setor (
  cd_setor  char(15) PRIMARY KEY,               -- CD_SETOR da malha 2022
  cd_mun    char(7)  NOT NULL,
  geom      geometry(MultiPolygon, 4326) NOT NULL
);
CREATE INDEX IF NOT EXISTS setor_geom_idx ON setor USING gist (geom);

-- Faces de quadra do setor (Agregados_por_setores_entorno_faces_BR, V05400–V05434). Só setores com Entorno.
-- Obstáculo e rampa só são levantados nas faces com calçada: *_sim + *_nao = calcada_sim.
CREATE TABLE IF NOT EXISTS setor_entorno (
  cd_setor      char(15) PRIMARY KEY REFERENCES setor(cd_setor) ON DELETE CASCADE,
  faces         integer NOT NULL,
  circ_pesada   integer NOT NULL, circ_leve integer NOT NULL, circ_pedestre integer NOT NULL,
  circ_aquavia  integer NOT NULL, circ_saltado integer NOT NULL,
  pav_sim       integer NOT NULL, pav_nao    integer NOT NULL, pav_nd    integer NOT NULL,
  bueiro_sim    integer NOT NULL, bueiro_nao integer NOT NULL, bueiro_nd integer NOT NULL,
  luz_sim       integer NOT NULL, luz_nao    integer NOT NULL, luz_nd    integer NOT NULL,
  onibus_sim    integer NOT NULL, onibus_nao integer NOT NULL, onibus_nd integer NOT NULL,
  bici_sim      integer NOT NULL, bici_nao   integer NOT NULL, bici_nd   integer NOT NULL,
  calcada_sim   integer NOT NULL, calcada_nao integer NOT NULL, calcada_nd integer NOT NULL,
  obst_sim      integer NOT NULL, obst_nao   integer NOT NULL, obst_nd   integer NOT NULL,
  rampa_sim     integer NOT NULL, rampa_nao  integer NOT NULL, rampa_nd  integer NOT NULL,
  arv_0         integer NOT NULL, arv_1a2    integer NOT NULL, arv_3a4   integer NOT NULL,
  arv_5mais     integer NOT NULL, arv_saltado integer NOT NULL
);

-- Vias do OSM (recorte MG + 30 km, o mesmo do Valhalla) com as classes de pedestre já calculadas pelo ETL.
-- Só as vias com alguma informação de pedestre (ou escada): sem a via, a API já entende "sem informação".
CREATE TABLE IF NOT EXISTS via_pedestre (
  way_id      bigint PRIMARY KEY,
  highway     text    NOT NULL,
  nome        text,
  calcada     text    NOT NULL CHECK (calcada IN ('via_pedestre', 'com_calcada', 'sem_calcada', 'sem_info')),
  superficie  text    NOT NULL CHECK (superficie IN ('pavimentada', 'nao_pavimentada', 'sem_info')),
  iluminacao  text    NOT NULL CHECK (iluminacao IN ('com', 'sem', 'sem_info')),
  lisura      text    NOT NULL CHECK (lisura IN ('boa', 'regular', 'ruim', 'sem_info')),
  escada      boolean NOT NULL,
  geom        geometry(LineString, 4326) NOT NULL
);
CREATE INDEX IF NOT EXISTS via_pedestre_geom_idx ON via_pedestre USING gist (geom);

-- Pontos de pedestre: travessias, guias e piso tátil. Classe nula = o ponto não tem aquela informação.
CREATE TABLE IF NOT EXISTS ponto_pedestre (
  node_id     bigint PRIMARY KEY,
  travessia   text CHECK (travessia IN ('com_faixa', 'semaforo', 'sem_marcacao', 'sem_info')),
  guia        text CHECK (guia IN ('rebaixada', 'alta')),
  piso_tatil  boolean,
  geom        geometry(Point, 4326) NOT NULL
);
CREATE INDEX IF NOT EXISTS ponto_pedestre_geom_idx ON ponto_pedestre USING gist (geom);
