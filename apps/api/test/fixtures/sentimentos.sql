-- Seed do mapa de sentimentos (ADR 0012). Datas relativas a now(): os filtros usam a janela de 7 dias.
INSERT INTO sentimentos.post
  (rede, id_externo, url, autor, texto, criado_em, termos, categorias, polaridade, classe, emocoes,
   tipo_posicao, cd_municipio, cnes, geom) VALUES
  ('bluesky', 'at://p1', 'https://bsky.app/p1', '@ana', 'Fui muito bem atendida na UBS Centro Saúde, vacina rápida!',
   now() - interval '1 day', '{vacina}', '{atencao_basica}', 0.7, 'positivo',
   '{"alegria": 1, "agrado": 1}', 'unidade', '3100001', '1000001', ST_SetSRID(ST_MakePoint(-43.95, -19.95), 4326)),
  ('mastodon', 'https://m/2', 'https://m/2', '@beto', 'Fila enorme no pronto-socorro de Alfa, um descaso',
   now() - interval '36 hours', '{pronto-socorro}', '{urgencia}', -0.8, 'negativo',
   '{"raiva": 1}', 'municipio', '3100001', NULL, ST_SetSRID(ST_MakePoint(-43.96, -19.96), 4326)),
  ('youtube', 'v3', 'https://youtu.be/v3', 'Canal Beta', 'Hospital de Beta abriu agendamento de exames',
   now() - interval '3 days', '{hospital,exame}', '{hospitalar,geral}', 0.0, 'neutro',
   NULL, 'exata', '3100002', NULL, ST_SetSRID(ST_MakePoint(-43.85, -19.95), 4326)),
  ('youtube', 'v4', 'https://youtu.be/v4', 'Canal Gama', 'Posto de saúde de Gama fechado',
   now() - interval '10 days', '{posto de saude}', '{atencao_basica}', -0.3, 'negativo',
   NULL, 'municipio', '3100003', NULL, ST_SetSRID(ST_MakePoint(-42.95, -19.95), 4326));

INSERT INTO sentimentos.agregado_dia
  (dia, cd_municipio, cnes, rede, n, n_positivo, n_neutro, n_negativo, soma_polaridade, alegria, raiva) VALUES
  (current_date - 1,  '3100001', '1000001', 'bluesky',  4, 3, 0, 1, 1.2, 3, 1),
  (current_date - 2,  '3100001', NULL,      'mastodon', 2, 0, 1, 1, -0.8, 0, 1),
  (current_date - 40, '3100001', NULL,      'mastodon', 9, 0, 0, 9, -7.0, 0, 9),
  (current_date - 3,  '3100002', NULL,      'youtube',  2, 0, 2, 0, 0.0, 0, 0);

INSERT INTO sentimentos.coleta (rede, iniciada_em, desde, ok, lidos, novos) VALUES
  ('bluesky',  '2026-01-01T09:00:00Z', '2025-12-25T09:00:00Z', true,  10, 1),
  ('bluesky',  '2026-01-02T09:00:00Z', '2026-01-01T08:00:00Z', false, 0, 0),
  ('mastodon', '2026-01-02T09:00:00Z', '2026-01-01T08:00:00Z', true,  5, 1);

-- A revisão exclui menções incidentais da lista e da série antes do expurgo.
INSERT INTO sentimentos.post
  (rede, id_externo, url, texto, criado_em, termos, categorias, polaridade, classe,
   tipo_posicao, cd_municipio, geom, relevante) VALUES
  ('mastodon', 'incidental', 'https://m/5', 'Acidentado socorrido pelo SAMU em Alfa',
   now(), '{SAMU}', '{urgencia}', -0.6, 'negativo', 'municipio', '3100001',
   ST_SetSRID(ST_MakePoint(-43.96, -19.96), 4326), false);
