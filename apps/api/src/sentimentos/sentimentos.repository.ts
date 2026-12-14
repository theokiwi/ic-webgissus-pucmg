import { Inject, Injectable } from '@nestjs/common';
import { POLOS_EMOCAO } from '@webgissus/domain';
import { Db } from '../database/database.module.js';
import { SQL_NORMALIZA, type FiltroPosts } from './sentimentos.params.js';

export interface PostRow {
  rede: string;
  url: string;
  autor: string | null;
  texto: string;
  criado_em: string;
  polaridade: number;
  classe: string;
  emocoes: Record<string, number> | null;
  tipo_posicao: string;
  cd_municipio: string;
  nome_municipio: string;
  cnes: string | null;
  nome_unidade: string | null;
  termos: string[];
  lon: number;
  lat: number;
  total: number;
}

export interface SerieRow {
  dia: string;
  total: number;
  exata: number;
  unidade: number;
  municipio: number;
  positivo: number;
  neutro: number;
  negativo: number;
}

export interface MunicipioRow {
  cd: string;
  n: number;
  positivo: number;
  neutro: number;
  negativo: number;
  soma: number;
  emocoes: Record<string, number>;
}

export interface ColetaRow {
  rede: string;
  ultima_em: string | null;
  ativa: boolean;
}

const HOJE_BRASILIA = `(now() AT TIME ZONE 'America/Sao_Paulo')::date`;
/** O schema `sentimentos` só existe onde a coleta roda (ADR 0012): sem ele, a resposta é vazia. */
const TABELA_INEXISTENTE = '42P01';
const SCHEMA_INEXISTENTE = '3F000';

/** WHERE comum a posts e série; parâmetros a partir de $1. */
function filtroPosts(f: FiltroPosts): { where: string; params: unknown[] } {
  const params: unknown[] = [f.redes, f.dias];
  const cond = ['p.relevante', `p.rede = ANY($1::text[])`, `p.criado_em >= now() - make_interval(days => $2::int)`];
  if (f.municipio) {
    params.push(f.municipio);
    cond.push(`p.cd_municipio = $${params.length}`);
  }
  if (f.centro) {
    params.push(f.centro.lon, f.centro.lat, f.centro.raioM);
    const n = params.length;
    cond.push(
      `ST_DWithin(p.geom::geography, ST_SetSRID(ST_MakePoint($${n - 2}, $${n - 1}), 4326)::geography, $${n})`,
    );
  }
  if (f.termos.length) {
    params.push(f.termos);
    cond.push(
      `EXISTS (SELECT 1 FROM unnest($${params.length}::text[]) t WHERE ${SQL_NORMALIZA('p.texto')} ~ ('\\m' || t || '\\M'))`,
    );
  }
  return { where: cond.join(' AND '), params };
}

@Injectable()
export class SentimentosRepository {
  constructor(@Inject(Db) private readonly db: Db) {}

  private async seguro<T>(consulta: () => Promise<T[]>): Promise<T[]> {
    try {
      return await consulta();
    } catch (e) {
      const codigo = (e as { code?: string }).code;
      if (codigo === TABELA_INEXISTENTE || codigo === SCHEMA_INEXISTENTE) return [];
      throw e;
    }
  }

  posts(f: FiltroPosts, limite: number) {
    const { where, params } = filtroPosts(f);
    params.push(limite);
    return this.seguro(() =>
      this.db.linhas<PostRow>(
        `SELECT p.rede, p.url, p.autor, p.texto, to_char(p.criado_em AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS criado_em,
                p.polaridade, p.classe, p.emocoes, p.tipo_posicao, p.cd_municipio::text AS cd_municipio,
                m.nome AS nome_municipio, p.cnes::text AS cnes, e.nome AS nome_unidade, p.termos,
                ST_X(p.geom) AS lon, ST_Y(p.geom) AS lat, (count(*) OVER ())::int AS total
           FROM sentimentos.post p
           JOIN municipio m ON m.cd = p.cd_municipio
           LEFT JOIN estabelecimento e ON e.cnes = p.cnes
          WHERE ${where}
          ORDER BY p.criado_em DESC, p.rede, p.url
          LIMIT $${params.length}`,
        params,
      ),
    );
  }

  serie(f: FiltroPosts) {
    const { where, params } = filtroPosts(f);
    return this.seguro(() =>
      this.db.linhas<SerieRow>(
        `WITH dias AS (
           SELECT generate_series(${HOJE_BRASILIA} - ($2::int - 1), ${HOJE_BRASILIA}, interval '1 day')::date AS dia
         ), p AS (
           SELECT (p.criado_em AT TIME ZONE 'America/Sao_Paulo')::date AS dia, p.tipo_posicao, p.classe
             FROM sentimentos.post p WHERE ${where}
         )
         SELECT to_char(d.dia, 'YYYY-MM-DD') AS dia, count(p.dia)::int AS total,
                count(*) FILTER (WHERE p.tipo_posicao = 'exata')::int AS exata,
                count(*) FILTER (WHERE p.tipo_posicao = 'unidade')::int AS unidade,
                count(*) FILTER (WHERE p.tipo_posicao = 'municipio')::int AS municipio,
                count(*) FILTER (WHERE p.classe = 'positivo')::int AS positivo,
                count(*) FILTER (WHERE p.classe = 'neutro')::int AS neutro,
                count(*) FILTER (WHERE p.classe = 'negativo')::int AS negativo
           FROM dias d LEFT JOIN p ON p.dia = d.dia
          GROUP BY d.dia ORDER BY d.dia`,
        params,
      ),
    );
  }

  municipios(redes: string[], dias: number) {
    const emocoes = POLOS_EMOCAO.map((p) => `'${p}', sum(a.${p})::int`).join(', ');
    return this.seguro(() =>
      this.db.linhas<MunicipioRow>(
        `SELECT a.cd_municipio::text AS cd, sum(a.n)::int AS n, sum(a.n_positivo)::int AS positivo,
                sum(a.n_neutro)::int AS neutro, sum(a.n_negativo)::int AS negativo,
                sum(a.soma_polaridade)::float8 AS soma, jsonb_build_object(${emocoes}) AS emocoes
           FROM sentimentos.agregado_dia a
          WHERE a.n > 0 AND a.rede = ANY($1::text[]) AND a.dia > ${HOJE_BRASILIA} - $2::int
          GROUP BY a.cd_municipio
          ORDER BY a.cd_municipio`,
        [redes, dias],
      ),
    );
  }

  coletas() {
    return this.seguro(() =>
      this.db.linhas<ColetaRow>(
        `SELECT DISTINCT ON (c.rede) c.rede,
                to_char((SELECT max(iniciada_em) FROM sentimentos.coleta o WHERE o.rede = c.rede AND o.ok)
                        AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS ultima_em,
                c.ok AS ativa
           FROM sentimentos.coleta c
          ORDER BY c.rede, c.id DESC`,
      ),
    );
  }
}
