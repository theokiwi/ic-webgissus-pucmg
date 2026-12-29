import type { Map as MlMap, RasterDEMSourceSpecification } from 'maplibre-gl';
import type { Opcoes3d } from '../../core/preferencias-mapa.service';
import { luzDoDia } from './luz';

const URL_RELEVO = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
const CREDITO_RELEVO = 'Relevo: Terrain Tiles (Mapzen/AWS)';
/** Acima disso o SRTM (~30 m) não tem mais detalhe: o tile seria maior sem mostrar nada novo. */
const ZOOM_MAX_RELEVO = 12;
const URL_SATELITE = 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2023_3857/default/g/{z}/{y}/{x}.jpg';
const CREDITO_SATELITE =
  '<a href="https://s2maps.eu" target="_blank" rel="noopener">Sentinel-2 cloudless 2023 por EOX</a> (dados Copernicus modificados)';
const ZOOM_MAX_SATELITE = 14;

/** Do meio do esmaecimento em diante o fundo já é o mapa-base claro. */
const ZOOM_SEM_SATELITE = 14.5;
/** Propriedade, valor sobre o satélite e valor padrão perto do chão. */
const PROPS_ROTULO = [
  ['text-color', '#ffffff', '#4a5560'],
  ['text-halo-color', 'rgba(10, 25, 38, 0.85)', '#ffffff'],
  ['text-halo-width', 1.4, 1.2],
] as const;

const INCLINACAO = 58;
const INCLINACAO_MAX = 75;
const INCLINACAO_MAX_2D = 60;
/** Desenhar mais que 1,5 pixel por pixel de CSS custa muito e quase não se nota com a câmera inclinada. */
const DENSIDADE_MAX = 1.5;
const DENSIDADE_MIN = 0.75;
/** Camadas próprias que ficam por cima do satélite, da mais baixa à mais alta. */
const ACIMA_DO_SATELITE = ['osm-uso-solo', 'osm-protegidas-fill', 'osm-rodovias-casing', 'mun-fill'];
const GRAUS_POR_SEGUNDO = 7;

/** Próxima densidade de pixels, pela média de ms por quadro do último movimento. */
export function proximaDensidade(atual: number, msPorQuadro: number, maxima: number): number {
  if (msPorQuadro > 30) return Math.max(DENSIDADE_MIN, atual * 0.8);
  if (msPorQuadro < 18) return Math.min(maxima, atual * 1.15);
  return atual;
}

/**
 * 3D leve (ADR 0011): relevo, satélite e prédios no próprio MapLibre do 2D, com dados abertos e sem token.
 * Liga e desliga na mesma instância, então pontos, rota e popups continuam os mesmos.
 */
export class Relevo3d {
  private ligado = false;
  private quadroGiro = 0;
  private quadroMedida = 0;
  private quadros = 0;
  private inicioMedida = 0;
  /** Cores originais dos rótulos do mapa-base, para devolver ao sair do satélite. */
  private readonly rotulos = new Map<string, Record<string, unknown>>();
  private readonly densidadeMax = Math.min(devicePixelRatio || 1, DENSIDADE_MAX);
  private densidade = this.densidadeMax;

  constructor(
    private readonly map: MlMap,
    private readonly aoGirar: (ativo: boolean) => void,
  ) {
    for (const ev of ['mousedown', 'touchstart', 'wheel'] as const) map.on(ev, () => this.girar(false));
    map.on('movestart', () => this.ligado && this.medir());
    map.on('moveend', () => this.ligado && this.ajustarDensidade());
  }

  /** Inclinação a manter nos enquadramentos: um voo novo cancela a animação que inclinava o mapa. */
  get inclinacao(): { pitch?: number } {
    return this.ligado ? { pitch: INCLINACAO } : {};
  }

  /** `null` volta ao mapa plano. */
  aplicar(o: Opcoes3d | null): void {
    if (!o) {
      this.desligar();
      return;
    }
    const m = this.map;
    this.garantirFontes();
    const luz = luzDoDia(o.luzSolar ? o.hora : 11);
    m.setTerrain({ source: 'relevo', exaggeration: o.exagero });
    m.setSky({
      'sky-color': luz.ceu,
      'horizon-color': luz.horizonte,
      'fog-color': luz.horizonte,
      'sky-horizon-blend': 0.6,
      'horizon-fog-blend': 0.6,
      'fog-ground-blend': 0.75,
      'atmosphere-blend': 0,
    });
    m.setLight({ anchor: 'map', position: [1.4, luz.azimute, luz.zenite], color: luz.cor, intensity: luz.intensidade });
    m.setPaintProperty('satelite', 'raster-brightness-max', luz.brilho);
    m.setPaintProperty('relevo-sombra', 'hillshade-illumination-direction', Math.round(luz.azimute));
    this.mostrar('satelite', o.base === 'satelite');
    this.mostrar('relevo-sombra', o.base === 'ruas');
    this.mostrar('predios', o.predios);
    this.rotulosClaros(o.base === 'satelite');

    if (this.ligado) return;
    this.ligado = true;
    m.setPixelRatio(this.densidade);
    m.setMaxPitch(INCLINACAO_MAX);
    m.easeTo({ pitch: INCLINACAO, duration: 900 });
  }

  girar(ligar: boolean): void {
    if (ligar === this.quadroGiro > 0) return;
    if (!ligar) {
      cancelAnimationFrame(this.quadroGiro);
      this.quadroGiro = 0;
      this.aoGirar(false);
      return;
    }
    let antes = performance.now();
    const passo = (agora: number) => {
      this.map.setBearing(this.map.getBearing() + ((agora - antes) / 1000) * GRAUS_POR_SEGUNDO);
      antes = agora;
      this.quadroGiro = requestAnimationFrame(passo);
    };
    this.quadroGiro = requestAnimationFrame(passo);
    this.aoGirar(true);
  }

  destruir(): void {
    cancelAnimationFrame(this.quadroGiro);
    cancelAnimationFrame(this.quadroMedida);
    this.ligado = false;
  }

  private desligar(): void {
    if (!this.ligado) return;
    this.ligado = false;
    this.girar(false);
    const m = this.map;
    m.setTerrain(null);
    for (const id of ['satelite', 'relevo-sombra', 'predios']) this.mostrar(id, false);
    this.rotulosClaros(false);
    m.setPixelRatio(devicePixelRatio || 1);
    m.easeTo({ pitch: 0, duration: 600 });
    m.once('moveend', () => !this.ligado && m.setMaxPitch(INCLINACAO_MAX_2D));
  }

  private mostrar(id: string, sim: boolean): void {
    if (this.map.getLayer(id)) this.map.setLayoutProperty(id, 'visibility', sim ? 'visible' : 'none');
  }

  /** Sobre o satélite, os rótulos cinza do mapa-base não se leem: ficam brancos com contorno escuro até a imagem sumir. */
  private rotulosClaros(claros: boolean): void {
    const m = this.map;
    if (claros && !this.rotulos.size) {
      for (const l of m.getStyle().layers) {
        if (l.type !== 'symbol' || l.source !== 'openmaptiles' || !l.layout?.['text-field'] || l.id.includes('shield')) continue;
        this.rotulos.set(l.id, Object.fromEntries(PROPS_ROTULO.map(([k]) => [k, m.getPaintProperty(l.id, k)])));
      }
    }
    for (const [id, original] of this.rotulos) {
      for (const [prop, clara, padrao] of PROPS_ROTULO) {
        const de = original[prop];
        // Expressões por zoom não cabem dentro de outra: nesses casos usa um valor fixo de perto.
        const perto = de === undefined || typeof de === 'object' ? padrao : de;
        m.setPaintProperty(id, prop, (claros ? ['step', ['zoom'], clara, ZOOM_SEM_SATELITE, perto] : de) as never);
      }
    }
  }

  /** Fontes e camadas só nascem quando o 3D é ligado pela primeira vez: quem fica no 2D não baixa nada disso. */
  private garantirFontes(): void {
    const m = this.map;
    if (m.getSource('relevo')) return;
    const relevo: RasterDEMSourceSpecification = { type: 'raster-dem', tiles: [URL_RELEVO], encoding: 'terrarium', tileSize: 256, maxzoom: ZOOM_MAX_RELEVO };
    m.addSource('relevo', { ...relevo, attribution: CREDITO_RELEVO });
    // O MapLibre pede uma fonte separada para a sombra; os arquivos são os mesmos e vêm do cache.
    m.addSource('relevo-sombra', relevo);
    m.addSource('satelite', { type: 'raster', tiles: [URL_SATELITE], tileSize: 256, maxzoom: ZOOM_MAX_SATELITE, attribution: CREDITO_SATELITE });

    const base = ACIMA_DO_SATELITE.find((id) => m.getLayer(id));
    m.addLayer(
      {
        id: 'satelite',
        type: 'raster',
        source: 'satelite',
        // De perto o Sentinel (10 m) borra: some aos poucos e deixa ver as ruas do mapa-base.
        paint: { 'raster-opacity': ['interpolate', ['linear'], ['zoom'], 13.5, 1, 15.5, 0], 'raster-fade-duration': 150 },
      },
      base,
    );
    m.addLayer(
      { id: 'relevo-sombra', type: 'hillshade', source: 'relevo-sombra', paint: { 'hillshade-exaggeration': 0.45, 'hillshade-shadow-color': '#33475b' } },
      base,
    );
    // Logo antes dos pontos: assim as camadas do chão continuam agrupadas e o relevo as pinta de uma vez.
    m.addLayer(
      {
        id: 'predios',
        type: 'fill-extrusion',
        source: 'openmaptiles',
        'source-layer': 'building',
        minzoom: 14,
        filter: ['!=', ['get', 'hide_3d'], true],
        paint: {
          'fill-extrusion-color': ['interpolate', ['linear'], ['coalesce', ['get', 'render_height'], 0], 0, '#ddd3c3', 30, '#cfd4dc', 90, '#a9b9cf'],
          'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 0],
          'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
          'fill-extrusion-opacity': ['interpolate', ['linear'], ['zoom'], 14, 0, 14.6, 0.92],
        },
      },
      'estab-cluster',
    );
  }

  // --- densidade de pixels pela folga do aparelho ---

  private medir(): void {
    cancelAnimationFrame(this.quadroMedida);
    this.quadros = 0;
    this.inicioMedida = performance.now();
    const contar = () => {
      this.quadros++;
      this.quadroMedida = requestAnimationFrame(contar);
    };
    this.quadroMedida = requestAnimationFrame(contar);
  }

  /** Só no fim do movimento, para a troca de resolução não aparecer no meio do arrasto. */
  private ajustarDensidade(): void {
    cancelAnimationFrame(this.quadroMedida);
    // O giro termina e começa um "movimento" a cada quadro: poucos quadros não dizem nada.
    if (this.quadros < 20) return;
    const nova = proximaDensidade(this.densidade, (performance.now() - this.inicioMedida) / this.quadros, this.densidadeMax);
    if (Math.abs(nova - this.densidade) < 0.05) return;
    this.densidade = nova;
    this.map.setPixelRatio(nova);
  }
}
