import {
  Inject,
  Injectable,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  agregarEntorno,
  classificarDeclividade,
  RITMOS,
  tempoMaximoCaminhadaMin,
  type CaminhabilidadeDTO,
  type TempoUnidadeDTO,
  type TrechoFeature,
} from '@webgissus/domain';
import type { CaminhabilidadeParams } from '../common/params.js';
import { CaminhabilidadeRepository, type UnidadeCandidata } from './caminhabilidade.repository.js';
import {
  metricasDeclividade,
  metricasOsm,
  metricasRede,
  pesosPorSetor,
  SEM_OSM,
  type TrechoEnriquecido,
} from './metricas.js';
import {
  comprimentoM,
  COMPRIMENTO_MIN_DECLIVIDADE_M,
  declividadePct,
  montarTrechos,
  opcoesPedestre,
  pontoMedio,
  type Trecho,
} from './trechos.js';

export const TIMEOUT_VALHALLA_MS = 15_000;
/** Teto de unidades na matriz do Valhalla (o padrão do servidor é 2.500 pares). */
export const MAX_UNIDADES_MATRIZ = 500;
/** Código do Valhalla para "nenhuma via perto do ponto". */
const VALHALLA_SEM_VIA = 171;

class ErroValhalla extends Error {
  constructor(
    readonly status: number,
    readonly codigo: number | null,
  ) {
    super(`Valhalla respondeu ${status}${codigo ? ` (código ${codigo})` : ''}`);
  }
}

@Injectable()
export class CaminhabilidadeService {
  constructor(
    @Inject(ConfigService) private readonly config: ConfigService,
    @Inject(CaminhabilidadeRepository) private readonly repo: CaminhabilidadeRepository,
  ) {}

  private async valhalla<T>(caminho: string, corpo: unknown): Promise<T> {
    const base = this.config.get<string>('VALHALLA_URL');
    if (!base) throw new ServiceUnavailableException('Serviço de rotas não configurado (VALHALLA_URL)');
    let resp: Response;
    try {
      resp = await fetch(`${base.replace(/\/+$/, '')}${caminho}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(corpo),
        signal: AbortSignal.timeout(TIMEOUT_VALHALLA_MS),
      });
    } catch {
      throw new ServiceUnavailableException('Serviço de rotas indisponível');
    }
    if (!resp.ok) {
      const erro = (await resp.json().catch(() => null)) as { error_code?: number } | null;
      throw new ErroValhalla(resp.status, erro?.error_code ?? null);
    }
    return (await resp.json()) as T;
  }

  async calcular({ lat, lon, raioKm, criterios }: CaminhabilidadeParams): Promise<CaminhabilidadeDTO> {
    const tempoMaxMin = tempoMaximoCaminhadaMin(raioKm);
    const tempoMaxS = tempoMaxMin * 60;
    const velocidadeKmh = RITMOS[criterios.ritmo].kmh;
    const perfil = { costing: 'pedestrian', costing_options: { pedestrian: opcoesPedestre(criterios) } };
    // A origem só se prende a uma via dentro do próprio raio: mais longe, a caminhada desenhada
    // começaria num lugar que a pessoa não alcança (Valhalla responde 171 → 422).
    const locations = [{ lat, lon, search_cutoff: Math.round(raioKm * 1000) }];

    let expansao: unknown;
    let isocrona: { features?: { geometry?: { type?: string } }[] } | null;
    let candidatas: UnidadeCandidata[];
    try {
      [expansao, isocrona, candidatas] = await Promise.all([
        this.valhalla('/expansion', {
          locations,
          ...perfil,
          contours: [{ time: tempoMaxMin }],
          action: 'isochrone',
          expansion_properties: ['duration', 'distance', 'edge_id', 'pred_edge_id'],
          skip_opposites: true,
        }),
        this.valhalla<{ features?: { geometry?: { type?: string } }[] }>('/isochrone', {
          locations,
          ...perfil,
          contours: [{ time: tempoMaxMin }],
          polygons: true,
        }).catch(() => null), // sem a área, só área/pedshed/cruzamentos ficam nulos
        // Em linha reta ninguém anda mais que pela rede: o raio da busca é o alcance máximo no ritmo.
        this.repo.unidades(lat, lon, ((velocidadeKmh * 1000) / 3600) * tempoMaxS),
      ]);
    } catch (e) {
      throw this.traduzir(e);
    }

    let trechos: Trecho[];
    try {
      trechos = montarTrechos(expansao, tempoMaxS);
    } catch {
      throw new ServiceUnavailableException('Resposta inválida do serviço de rotas');
    }

    // Com search_cutoff o /expansion não dá erro 171: só volta vazio quando não há via no raio.
    if (trechos.length === 0) throw new UnprocessableEntityException(SEM_RUAS);

    const meios = trechos.map((t) => pontoMedio(t.coords));
    const poligono = isocrona?.features?.find((f) => (f.geometry?.type ?? '').endsWith('Polygon'))?.geometry;
    const multilinha = JSON.stringify({ type: 'MultiLineString', coordinates: trechos.map((t) => t.coords) });
    const [alturas, atributos, pontos, areaKm2, unidades] = await Promise.all([
      this.alturas(trechos),
      this.repo.atributos(meios),
      trechos.length ? this.repo.pontos(multilinha) : Promise.resolve([]),
      poligono ? this.repo.areaKm2(JSON.stringify(poligono)) : Promise.resolve(null),
      this.tempos(lat, lon, perfil, candidatas, tempoMaxS),
    ]);

    const enriquecidos: TrechoEnriquecido[] = trechos.map((t, i) => ({
      ...t,
      decl: alturas ? declividadePct(alturas[2 * i], alturas[2 * i + 1], comprimentoM(t.coords)) : null,
      osm: atributos[i]?.osm ?? null,
      setor: atributos[i]?.setor ?? null,
    }));

    const pesos = pesosPorSetor(enriquecidos);
    const faces = await this.repo.faces([...pesos.keys()].filter((k): k is string => k !== null));
    const censo = agregarEntorno([...pesos].map(([cd, peso]) => ({ peso, faces: cd ? (faces.get(cd) ?? null) : null })));

    return {
      tempoMaxS,
      criterios,
      elevacao: alturas !== null,
      trechos: { type: 'FeatureCollection', features: enriquecidos.map(paraFeature) },
      metricas: {
        rede: metricasRede(trechos, areaKm2, velocidadeKmh, tempoMaxS),
        declividade: metricasDeclividade(enriquecidos),
        osm: metricasOsm(enriquecidos, pontos),
        censo,
      },
      unidades,
    };
  }

  /**
   * Alturas das duas pontas de cada trecho (pares na ordem dos trechos), pelo /height do Valhalla.
   * null quando o servidor não tem elevação (todas nulas) ou o /height falha.
   */
  private async alturas(trechos: readonly Trecho[]): Promise<(number | null)[] | null> {
    if (trechos.length === 0) return null;
    const shape = trechos.flatMap((t) => {
      const [a, b] = [t.coords[0], t.coords[t.coords.length - 1]];
      return [
        { lon: a[0], lat: a[1] },
        { lon: b[0], lat: b[1] },
      ];
    });
    // Trechos curtos não usam altura; ainda assim vão no pedido para manter os índices alinhados.
    if (!trechos.some((t) => comprimentoM(t.coords) >= COMPRIMENTO_MIN_DECLIVIDADE_M)) return null;
    try {
      const r = await this.valhalla<{ height?: (number | null)[] }>('/height', { shape, range: false });
      const h = r.height;
      if (!Array.isArray(h) || h.length !== shape.length || h.every((v) => v === null)) return null;
      return h;
    } catch {
      return null;
    }
  }

  /** Tempo a pé pela rede (matriz do Valhalla) das unidades que ficam dentro do tempo máximo. */
  private async tempos(
    lat: number,
    lon: number,
    perfil: object,
    candidatas: readonly UnidadeCandidata[],
    tempoMaxS: number,
  ): Promise<TempoUnidadeDTO[]> {
    const alvo = candidatas.slice(0, MAX_UNIDADES_MATRIZ);
    if (alvo.length === 0) return [];
    let r: { sources_to_targets?: ({ time: number | null; distance: number | null } | null)[][] };
    try {
      r = await this.valhalla('/sources_to_targets', {
        sources: [{ lat, lon }],
        targets: alvo.map((u) => ({ lat: u.lat, lon: u.lon })),
        ...perfil,
      });
    } catch {
      return []; // a lista continua com a linha reta; o painel avisa que o tempo a pé não veio
    }
    const linha = r.sources_to_targets?.[0] ?? [];
    return alvo
      .map((u, j) => ({ u, c: linha[j] }))
      .filter((x): x is { u: UnidadeCandidata; c: { time: number; distance: number } } =>
        x.c?.time != null && x.c.distance != null && x.c.time <= tempoMaxS,
      )
      .map(({ u, c }) => ({ cnes: u.cnes, tempoS: Math.round(c.time), distanciaM: Math.round(c.distance * 1000) }))
      .sort((a, b) => a.tempoS - b.tempoS);
  }

  private traduzir(e: unknown): Error {
    if (e instanceof ErroValhalla) {
      if (e.codigo === VALHALLA_SEM_VIA) {
        return new UnprocessableEntityException(SEM_RUAS);
      }
      return new ServiceUnavailableException(`Serviço de rotas respondeu ${e.status}`);
    }
    return e instanceof Error ? e : new Error(String(e));
  }
}

const SEM_RUAS = 'Nenhuma rua ou caminho a pé dentro do raio a partir deste ponto';

const arred = (v: number, casas = 0) => Math.round(v * 10 ** casas) / 10 ** casas;

function paraFeature(t: TrechoEnriquecido): TrechoFeature {
  const o = t.osm ?? SEM_OSM;
  return {
    type: 'Feature',
    // 5 casas ≈ 1 m: basta para desenhar e corta ~15% do JSON (a declividade já foi calculada).
    geometry: { type: 'LineString', coordinates: t.coords.map(([x, y]) => [arred(x, 5), arred(y, 5)]) },
    properties: {
      t0: arred(t.t0),
      t1: arred(t.t1),
      m: arred(t.m, 1),
      decl: t.decl === null ? null : arred(t.decl, 1),
      declClasse: classificarDeclividade(t.decl),
      calcada: o.calcada,
      superficie: o.superficie,
      iluminacao: o.iluminacao,
      lisura: o.lisura,
      nome: o.nome,
    },
  };
}
