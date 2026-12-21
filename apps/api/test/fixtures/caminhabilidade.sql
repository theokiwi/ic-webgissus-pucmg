-- Caminhabilidade (ADR 0014): um setor com Entorno cobrindo as duas arestas do Valhalla falso do e2e,
-- uma via com calçada e luz sob a 2ª aresta e uma travessia com faixa nela.
INSERT INTO setor (cd_setor, cd_mun, geom) VALUES
  ('310000105000001', '3100001', ST_Multi(ST_MakeEnvelope(-43.952, -19.952, -43.947, -19.947, 4326)));

-- 10 faces: 8 com calçada (2 delas com obstáculo, 6 com rampa), 1 sem, 1 sem informação.
INSERT INTO setor_entorno VALUES
  ('310000105000001', 10,
   9, 1, 0, 0, 0,      -- circulação: pesada, leve, pedestre, aquavia, saltado
   10, 0, 0,           -- pavimentação
   8, 2, 0,            -- bueiro
   10, 0, 0,           -- iluminação
   3, 7, 0,            -- ponto de ônibus
   0, 10, 0,           -- via para bicicleta
   8, 1, 1,            -- calçada
   2, 6, 2,            -- obstáculo (nd = faces sem calçada)
   6, 2, 2,            -- rampa
   1, 2, 3, 4, 0);     -- arborização: 0, 1–2, 3–4, 5+, saltado

INSERT INTO via_pedestre (way_id, highway, nome, calcada, superficie, iluminacao, lisura, escada, geom) VALUES
  (1, 'residential', 'Rua Leste', 'com_calcada', 'pavimentada', 'com', 'boa', false,
   ST_SetSRID(ST_MakeLine(ST_MakePoint(-43.95, -19.949), ST_MakePoint(-43.949, -19.949)), 4326));

INSERT INTO ponto_pedestre (node_id, travessia, guia, piso_tatil, geom) VALUES
  (1, 'com_faixa', 'rebaixada', true, ST_SetSRID(ST_MakePoint(-43.9495, -19.949), 4326)),
  (2, 'semaforo', NULL, NULL, ST_SetSRID(ST_MakePoint(-43.90, -19.90), 4326)); -- longe: não conta
