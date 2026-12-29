import type { BBox, ClasseSentimento, PostSentimentoDTO, SentimentoMunicipioDTO } from '@webgissus/domain';
import type { GeoJSONSource, Map as MlMap } from 'maplibre-gl';
import { classeDe } from '../../core/escala';
import { circuloGeoJSON } from '../../core/geojson';
import { ESTILO_BASE } from '../mapa/mapa-controller';

/**
 * Cores do sentimento (escala divergente vermelho ↔ azul com cinza no meio; validadas para daltonismo).
 * O cinza do neutro é o ponto médio, não uma categoria.
 */
export const COR_CLASSE: Record<ClasseSentimento, string> = {
  negativo: '#ec4647',
  neutro: '#8c959f',
  positivo: '#257de0',
};

/** Classes da média de polaridade por município: o miolo (−0,05 a 0,05) é o mesmo limiar do neutro no ETL. */
export const QUEBRAS_MEDIA = [-0.3, -0.05, 0.05, 0.3] as const;
export const CORES_MEDIA = ['#c62828', '#f4a09a', '#e6e6e6', '#9dc8f7', '#1b64be'] as const;
export const ROTULOS_MEDIA = [
  'Muito negativo',
  'Negativo',
  'Neutro',
  'Positivo',
  'Muito positivo',
] as const;

export interface AcoesSentimentosMapa {
  /** Clique num município sem post embaixo. */
  municipio(cd: string): void;
  /** Clique em um ou mais posts no mesmo ponto (índices na lista atual). */
  posts(indices: number[]): void;
}

const ATRIBUICAO =
  'Malha: <a href="https://www.ibge.gov.br" target="_blank" rel="noopener">IBGE</a> · Emoções: <a href="https://saifmohammad.com/WebPages/NRC-Emotion-Lexicon.htm" target="_blank" rel="noopener">NRC EmoLex</a>';

const VAZIO = { type: 'FeatureCollection' as const, features: [] };

/** Margens para o alvo não ficar atrás do painel (à esquerda no computador, embaixo no celular). */
function folgas(container: HTMLElement): { top: number; right: number; bottom: number; left: number } {
  const { clientWidth: l, clientHeight: a } = container;
  return l <= 900 ? { top: 76, right: 20, bottom: Math.round(a * 0.45) + 12, left: 20 } : { top: 84, right: 76, bottom: 32, left: 420 };
}

/** Mapa 2D da página /sentimentos: coroplético por município (30 dias) e posts como pontos (7 dias). */
export class SentimentosMapa {
  private map!: MlMap;
  private carregado = false;
  private pendente: (() => void)[] = [];

  private constructor(private readonly ml: typeof import('maplibre-gl')) {}

  static async criar(container: HTMLElement, acoes: AcoesSentimentosMapa): Promise<SentimentosMapa> {
    const [ml, pm] = await Promise.all([import('maplibre-gl'), import('pmtiles')]);
    const c = new SentimentosMapa(ml);
    c.iniciar(container, pm, acoes);
    return c;
  }

  private iniciar(container: HTMLElement, pm: typeof import('pmtiles'), acoes: AcoesSentimentosMapa): void {
    const { Map, NavigationControl, addProtocol, setWorkerUrl } = this.ml;
    setWorkerUrl(`${location.origin}/maplibre/maplibre-gl-worker.mjs`);
    // O protocolo é global no MapLibre; registrar de novo (vindo do mapa principal) só troca o handler.
    addProtocol('pmtiles', new pm.Protocol().tile);
    this.map = new Map({
      container,
      style: ESTILO_BASE,
      bounds: [-51.05, -22.93, -39.85, -14.22],
      fitBoundsOptions: { padding: folgas(container) },
      attributionControl: { compact: true, customAttribution: ATRIBUICAO },
    });
    this.map.addControl(new NavigationControl({ showCompass: false }), 'top-right');
    this.map.once('style.load', () => {
      this.adicionarCamadas();
      this.ligar(acoes);
      this.carregado = true;
      for (const f of this.pendente.splice(0)) f();
    });
  }

  private quandoPronto(f: () => void): void {
    if (this.carregado) f();
    else this.pendente.push(f);
  }

  private adicionarCamadas(): void {
    const m = this.map;
    const primeiroTexto = m.getStyle().layers.find((l) => l.type === 'symbol')?.id;
    m.addSource('municipios', { type: 'vector', url: `pmtiles://${location.origin}/tiles/municipios.pmtiles` });
    m.addLayer(
      {
        id: 'mun-fill',
        type: 'fill',
        source: 'municipios',
        'source-layer': 'municipios',
        paint: { 'fill-color': 'rgba(0,0,0,0)', 'fill-opacity': 0.72 },
      },
      primeiroTexto,
    );
    m.addLayer(
      {
        id: 'mun-line',
        type: 'line',
        source: 'municipios',
        'source-layer': 'municipios',
        paint: { 'line-color': '#6e7781', 'line-opacity': 0.35, 'line-width': ['interpolate', ['linear'], ['zoom'], 5, 0.3, 10, 1] },
      },
      primeiroTexto,
    );
    m.addLayer(
      {
        id: 'mun-sel',
        type: 'line',
        source: 'municipios',
        'source-layer': 'municipios',
        filter: ['==', ['to-string', ['get', 'cd']], ''],
        paint: { 'line-color': '#0d47a1', 'line-width': 3 },
      },
      primeiroTexto,
    );
    m.addSource('circulo', { type: 'geojson', data: VAZIO });
    m.addLayer({ id: 'circulo-fill', type: 'fill', source: 'circulo', paint: { 'fill-color': '#1565c0', 'fill-opacity': 0.06 } });
    m.addLayer({
      id: 'circulo-line',
      type: 'line',
      source: 'circulo',
      paint: { 'line-color': '#1565c0', 'line-width': 2, 'line-dasharray': [2, 2] },
    });
    m.addSource('posts', { type: 'geojson', data: VAZIO });
    m.addLayer({
      id: 'posts-pt',
      type: 'circle',
      source: 'posts',
      paint: {
        'circle-color': ['match', ['get', 'classe'], 'positivo', COR_CLASSE.positivo, 'negativo', COR_CLASSE.negativo, COR_CLASSE.neutro],
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 5, 5, 12, 8],
        'circle-stroke-color': '#ffffff',
        'circle-stroke-width': 2,
        'circle-opacity': 0.9,
      },
    });
  }

  private ligar(acoes: AcoesSentimentosMapa): void {
    const m = this.map;
    m.on('click', (e) => {
      const pts = m.queryRenderedFeatures(e.point, { layers: ['posts-pt'] });
      if (pts.length) {
        acoes.posts(pts.map((f) => Number(f.properties['i'])).sort((a, b) => a - b));
        return;
      }
      const mun = m.queryRenderedFeatures(e.point, { layers: ['mun-fill'] })[0];
      if (mun) acoes.municipio(String(mun.properties['cd']));
    });
    m.on('mouseenter', 'posts-pt', () => (m.getCanvas().style.cursor = 'pointer'));
    m.on('mouseleave', 'posts-pt', () => (m.getCanvas().style.cursor = ''));
  }

  /** Pinta os municípios pela média (nula com poucos posts: sem cor, só o contorno). */
  definirCoropletico(municipios: readonly SentimentoMunicipioDTO[]): void {
    this.quandoPronto(() => {
      const pares = municipios
        .filter((x) => x.media !== null)
        .flatMap((x) => [x.cd, CORES_MEDIA[classeDe(x.media, QUEBRAS_MEDIA)]]);
      const cor = pares.length
        ? ['match', ['to-string', ['get', 'cd']], ...pares, 'rgba(0,0,0,0)']
        : 'rgba(0,0,0,0)';
      this.map.setPaintProperty('mun-fill', 'fill-color', cor as never);
    });
  }

  definirPosts(posts: readonly PostSentimentoDTO[]): void {
    this.quandoPronto(() => {
      (this.map.getSource('posts') as GeoJSONSource).setData({
        type: 'FeatureCollection',
        features: posts.map((p, i) => ({
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [p.lon, p.lat] },
          properties: { i, classe: p.classe },
        })),
      });
    });
  }

  definirCirculo(c: { lat: number; lon: number; raioM: number } | null): void {
    this.quandoPronto(() => {
      (this.map.getSource('circulo') as GeoJSONSource).setData(
        c ? { type: 'FeatureCollection', features: [circuloGeoJSON(c, c.raioM)] } : VAZIO,
      );
    });
  }

  destacarMunicipio(cd: string | null): void {
    this.quandoPronto(() => this.map.setFilter('mun-sel', ['==', ['to-string', ['get', 'cd']], cd ?? '']));
  }

  enquadrar(bbox: BBox): void {
    this.quandoPronto(() => this.map.fitBounds(bbox, { padding: folgas(this.map.getContainer()), duration: 700, maxZoom: 14 }));
  }

  /** Recalcula o tamanho (o painel muda de largura no celular/desktop). */
  redimensionar(): void {
    this.map?.resize();
  }

  destruir(): void {
    this.map?.remove();
  }
}
