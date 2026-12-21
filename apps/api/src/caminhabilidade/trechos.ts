import {
  DECLIVIDADE_MAX_CADEIRA,
  RITMOS,
  type CriteriosCaminhada,
} from '@webgissus/domain';

/** Ponto [lon, lat]. */
export type Coord = [number, number];

/** Trecho alcançado a pé, já cortado no tempo máximo. */
export interface Trecho {
  coords: Coord[];
  /** Tempo a pé desde a origem no início e no fim (s). */
  t0: number;
  t1: number;
  /** Comprimento pela rede (m). */
  m: number;
}

/** Trechos mais curtos que isso não têm declividade: o SRTM (~30 m) não resolve (ADR 0014). */
export const COMPRIMENTO_MIN_DECLIVIDADE_M = 20;

/** Pesos das preferências no perfil a pé do Valhalla (decisão técnica, ADR 0014). */
export const FATOR_PREFERE_CALCADA = 0.5;
export const USE_LIT_PREFERE_ILUMINADA = 1;

/** costing_options.pedestrian do Valhalla para os critérios escolhidos. */
export function opcoesPedestre(c: CriteriosCaminhada): Record<string, number | string> {
  return {
    walking_speed: RITMOS[c.ritmo].kmh,
    ...(c.calcada ? { sidewalk_factor: FATOR_PREFERE_CALCADA, walkway_factor: FATOR_PREFERE_CALCADA } : {}),
    ...(c.iluminacao ? { use_lit: USE_LIT_PREFERE_ILUMINADA } : {}),
    ...(c.cadeiraDeRodas ? { type: 'wheelchair', max_grade: DECLIVIDADE_MAX_CADEIRA } : {}),
  };
}

const RAIO_TERRA_M = 6_371_008.8;
const rad = (g: number) => (g * Math.PI) / 180;

/** Distância geodésica (haversine) entre dois pontos [lon, lat], em metros. */
export function distanciaM(a: Coord, b: Coord): number {
  const dLat = rad(b[1] - a[1]);
  const dLon = rad(b[0] - a[0]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLon / 2) ** 2;
  return 2 * RAIO_TERRA_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function comprimentoM(coords: readonly Coord[]): number {
  let s = 0;
  for (let i = 1; i < coords.length; i++) s += distanciaM(coords[i - 1], coords[i]);
  return s;
}

const arred6 = (v: number) => Math.round(v * 1e6) / 1e6;

/** Parte inicial da linha até a fração `f` (0–1) do seu comprimento. */
export function cortarLinha(coords: readonly Coord[], f: number): Coord[] {
  if (f >= 1) return [...coords];
  if (coords.length < 2 || f <= 0) return coords.slice(0, 1);
  const alvo = comprimentoM(coords) * f;
  const saida: Coord[] = [coords[0]];
  let andado = 0;
  for (let i = 1; i < coords.length; i++) {
    const seg = distanciaM(coords[i - 1], coords[i]);
    if (andado + seg >= alvo) {
      const r = seg > 0 ? (alvo - andado) / seg : 0;
      const [x0, y0] = coords[i - 1];
      const [x1, y1] = coords[i];
      saida.push([arred6(x0 + (x1 - x0) * r), arred6(y0 + (y1 - y0) * r)]);
      return saida;
    }
    andado += seg;
    saida.push(coords[i]);
  }
  return saida;
}

/** Os últimos `metros` da linha (a parte de uma aresta da origem que a caminhada percorre). */
export function caudaLinha(coords: readonly Coord[], metros: number): Coord[] {
  const total = comprimentoM(coords);
  if (metros >= total) return [...coords];
  return cortarLinha([...coords].reverse(), total > 0 ? metros / total : 0).reverse();
}

interface FeicaoExpansao {
  geometry?: { type?: string; coordinates?: Coord[] };
  properties?: { duration?: number; distance?: number; edge_id?: number; pred_edge_id?: number };
}

/**
 * Converte a resposta do /expansion do Valhalla em trechos cortados no tempo máximo.
 * Cada aresta traz tempo e distância acumulados no fim; o início é o fim da aresta anterior
 * (pred_edge_id). Sem a anterior na resposta (arestas da origem), o início sai da velocidade
 * média da própria aresta, e a geometria fica só com a parte andada (o fim da aresta).
 * A geometria segue o sentido da caminhada (conferido no Valhalla 3.9.1).
 */
export function montarTrechos(resp: unknown, tempoMaxS: number): Trecho[] {
  const feicoes = (resp as { features?: FeicaoExpansao[] } | null)?.features;
  if (!Array.isArray(feicoes)) throw new Error('resposta do /expansion sem features');
  const porId = new Map<number, { t: number; d: number }>();
  for (const f of feicoes) {
    const p = f.properties;
    if (p?.edge_id !== undefined && p.duration !== undefined && p.distance !== undefined) {
      porId.set(p.edge_id, { t: p.duration, d: p.distance });
    }
  }

  const trechos: Trecho[] = [];
  for (const f of feicoes) {
    const p = f.properties;
    const geometria = f.geometry?.coordinates;
    if (!p || p.duration === undefined || p.distance === undefined || !geometria || geometria.length < 2) continue;
    const t1 = p.duration;
    const geom = comprimentoM(geometria);
    let coords = geometria;
    const pred = p.pred_edge_id !== undefined ? porId.get(p.pred_edge_id) : undefined;
    let t0: number;
    let m: number;
    if (pred) {
      t0 = pred.t;
      m = Math.max(0, p.distance - pred.d);
    } else {
      // A origem cai no meio da aresta: só o fim dela (do ponto preso até o nó final) é andado.
      m = Math.min(geom, p.distance);
      t0 = p.distance > 0 ? Math.max(0, t1 - (m * t1) / p.distance) : 0;
      coords = caudaLinha(geometria, m);
    }
    if (t0 >= tempoMaxS || m <= 0) continue;
    if (t1 <= tempoMaxS) {
      trechos.push({ coords, t0, t1, m });
      continue;
    }
    const fracao = t1 > t0 ? (tempoMaxS - t0) / (t1 - t0) : 0;
    const cortado = cortarLinha(coords, fracao);
    if (cortado.length >= 2) trechos.push({ coords: cortado, t0, t1: tempoMaxS, m: m * fracao });
  }
  return trechos;
}

/** Declividade (%) pelo desnível entre as pontas; null sem alturas ou em trecho curto. */
export function declividadePct(h0: number | null, h1: number | null, comprimento: number): number | null {
  if (h0 === null || h1 === null || !Number.isFinite(h0) || !Number.isFinite(h1)) return null;
  if (comprimento < COMPRIMENTO_MIN_DECLIVIDADE_M) return null;
  return (Math.abs(h1 - h0) / comprimento) * 100;
}

const chave = (c: Coord) => `${c[0].toFixed(6)},${c[1].toFixed(6)}`;

/** Pontas compartilhadas por 3 ou mais trechos (cruzamentos da rede alcançada). */
export function contarCruzamentos(trechos: readonly Pick<Trecho, 'coords'>[]): number {
  const grau = new Map<string, number>();
  for (const t of trechos) {
    for (const c of [t.coords[0], t.coords[t.coords.length - 1]]) {
      const k = chave(c);
      grau.set(k, (grau.get(k) ?? 0) + 1);
    }
  }
  let n = 0;
  for (const g of grau.values()) if (g >= 3) n++;
  return n;
}

/** Ponto no meio do trecho (pela distância), usado para achar a via do OSM e o setor. */
export function pontoMedio(coords: readonly Coord[]): Coord {
  const parte = cortarLinha(coords, 0.5);
  return parte[parte.length - 1];
}
