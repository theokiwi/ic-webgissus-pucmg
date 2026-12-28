import { Inject, Injectable } from '@nestjs/common';
import type { FacesEntorno } from '@webgissus/domain';
import { Db } from '../database/database.module.js';
import type { AtributosOsm, PontoPedestre } from './metricas.js';
import type { Coord } from './trechos.js';

/** Tolerância para achar a via do OSM sob o ponto médio do trecho do Valhalla (~2 m, em graus). */
export const TOLERANCIA_VIA_GRAUS = 2e-5;
/** Pontos de pedestre a até 5 m das ruas alcançadas (ADR 0014). */
export const DISTANCIA_PONTOS_M = 5;

interface AtributosRow {
  i: string;
  calcada: AtributosOsm['calcada'] | null;
  superficie: AtributosOsm['superficie'] | null;
  iluminacao: AtributosOsm['iluminacao'] | null;
  lisura: AtributosOsm['lisura'] | null;
  escada: boolean | null;
  nome: string | null;
  cd_setor: string | null;
}

interface FacesRow {
  cd_setor: string;
  [coluna: string]: string | number;
}

interface PontoRow {
  travessia: PontoPedestre['travessia'];
  guia: PontoPedestre['guia'];
  piso_tatil: boolean | null;
}

export interface UnidadeCandidata {
  cnes: string;
  lon: number;
  lat: number;
  distanciaM: number;
}

@Injectable()
export class CaminhabilidadeRepository {
  constructor(@Inject(Db) private readonly db: Db) {}

  /** Via do OSM mais próxima (até ~2 m) e setor censitário do ponto médio de cada trecho, na ordem recebida. */
  async atributos(pontos: readonly Coord[]): Promise<{ osm: AtributosOsm | null; setor: string | null }[]> {
    if (pontos.length === 0) return [];
    const linhas = await this.db.linhas<AtributosRow>(
      `WITH t AS (
         SELECT i, ST_SetSRID(ST_MakePoint(lon, lat), 4326) AS g
           FROM unnest($1::float8[], $2::float8[]) WITH ORDINALITY AS u(lon, lat, i)
       )
       SELECT t.i::text AS i, v.calcada, v.superficie, v.iluminacao, v.lisura, v.escada, v.nome, s.cd_setor::text AS cd_setor
         FROM t
         LEFT JOIN LATERAL (
           SELECT calcada, superficie, iluminacao, lisura, escada, nome
             FROM via_pedestre
            WHERE ST_DWithin(geom, t.g, $3::float8)
            ORDER BY geom <-> t.g
            LIMIT 1
         ) v ON true
         LEFT JOIN LATERAL (
           SELECT cd_setor FROM setor WHERE ST_Intersects(geom, t.g) LIMIT 1
         ) s ON true`,
      [pontos.map((p) => p[0]), pontos.map((p) => p[1]), TOLERANCIA_VIA_GRAUS],
    );
    const saida: { osm: AtributosOsm | null; setor: string | null }[] = pontos.map(() => ({ osm: null, setor: null }));
    for (const r of linhas) {
      saida[Number(r.i) - 1] = {
        setor: r.cd_setor,
        osm:
          r.calcada === null
            ? null
            : {
                calcada: r.calcada,
                superficie: r.superficie!,
                iluminacao: r.iluminacao!,
                lisura: r.lisura!,
                escada: r.escada ?? false,
                nome: r.nome,
              },
      };
    }
    return saida;
  }

  /** Faces de quadra dos setores (só os que têm Entorno). */
  async faces(setores: readonly string[]): Promise<Map<string, FacesEntorno>> {
    if (setores.length === 0) return new Map();
    const linhas = await this.db.linhas<FacesRow>(
      `SELECT * FROM setor_entorno WHERE cd_setor = ANY($1::text[])`,
      [setores],
    );
    return new Map(linhas.map((r) => [r.cd_setor, paraFaces(r)]));
  }

  /** Travessias, guias e piso tátil a até 5 m das ruas alcançadas (geometria em GeoJSON MultiLineString). */
  pontos(multilinha: string) {
    return this.db
      .linhas<PontoRow>(
        `WITH r AS (SELECT ST_GeomFromGeoJSON($1) AS g)
         SELECT p.travessia, p.guia, p.piso_tatil
           FROM ponto_pedestre p, r
          WHERE ST_DWithin(p.geom, r.g, $2::float8 * 1.2 / 111320.0) -- pré-filtro no índice (folga p/ a longitude)
            AND ST_DWithin(p.geom::geography, r.g::geography, $2::float8)`,
        [multilinha, DISTANCIA_PONTOS_M],
      )
      .then((ls) => ls.map((p): PontoPedestre => ({ travessia: p.travessia, guia: p.guia, pisoTatil: p.piso_tatil })));
  }

  /** Área (km²) do polígono da isócrona (GeoJSON). */
  async areaKm2(geojson: string): Promise<number | null> {
    const r = await this.db.primeira<{ km2: number | null }>(
      `SELECT ST_Area(ST_MakeValid(ST_GeomFromGeoJSON($1))::geography) / 1e6 AS km2`,
      [geojson],
    );
    return r?.km2 ?? null;
  }

  /** Unidades do universo (só coord_ok, como o "Perto de mim") a até `raioM` em linha reta. */
  unidades(lat: number, lon: number, raioM: number) {
    return this.db.linhas<UnidadeCandidata>(
      `WITH ref AS (SELECT ST_SetSRID(ST_MakePoint($2, $1), 4326)::geography AS g)
       SELECT e.cnes::text AS cnes, ST_X(e.geom) AS lon, ST_Y(e.geom) AS lat,
              ST_Distance(e.geom::geography, ref.g)::float8 AS "distanciaM"
         FROM ref, estabelecimento e
        WHERE e.coord_ok AND ST_DWithin(e.geom::geography, ref.g, $3::float8)
        ORDER BY e.geom::geography <-> ref.g`,
      [lat, lon, raioM],
    );
  }
}

const sn = (r: FacesRow, p: string) => ({ sim: Number(r[`${p}_sim`]), nao: Number(r[`${p}_nao`]), nd: Number(r[`${p}_nd`]) });

export function paraFaces(r: FacesRow): FacesEntorno {
  return {
    faces: Number(r.faces),
    circulacao: {
      pesada: Number(r.circ_pesada),
      leve: Number(r.circ_leve),
      pedestre: Number(r.circ_pedestre),
      aquavia: Number(r.circ_aquavia),
      saltado: Number(r.circ_saltado),
    },
    pavimentacao: sn(r, 'pav'),
    bueiro: sn(r, 'bueiro'),
    iluminacao: sn(r, 'luz'),
    pontoOnibus: sn(r, 'onibus'),
    viaBicicleta: sn(r, 'bici'),
    calcada: sn(r, 'calcada'),
    obstaculo: sn(r, 'obst'),
    rampa: sn(r, 'rampa'),
    arborizacao: {
      nenhuma: Number(r.arv_0),
      de1a2: Number(r.arv_1a2),
      de3a4: Number(r.arv_3a4),
      cincoOuMais: Number(r.arv_5mais),
      saltado: Number(r.arv_saltado),
    },
  };
}
