import { CATEGORIAS, type BBox } from '@webgissus/domain';
import { distanciaDoZoom, enquadramento, metrosPorPixel, zoomDaDistancia } from '../../core/camera';
import { TILES_OSM } from '../../core/camadas-osm';
import type { TrechoNoMapa } from '../../core/caminhada';
import { circuloGeoJSON, type PontoFeature } from '../../core/geojson';
import type { CamadasOsm } from '../../core/preferencias-mapa.service';
import { ZOOM_MINIMO_SETORES } from '../../core/setores';
import type { Tema } from '../../core/temas';
import type {
  AcoesMapa,
  Contexto3d,
  ControladorMapa,
  Folgas,
  ItemPerto,
  PontoRua,
  Vista,
} from '../mapa/controlador';
import { conteudoPopupMunicipio, conteudoPopupSetor } from '../mapa/mapa-controller';
import { carregarCesium, ehMovel, type Cesium, type CesiumNS } from './cesium';
import * as desenho from './desenho';
import * as icones from './icones';
import { criarProvedor, type Parte } from './provedor-imagem';
import { criarTerrenoTerrarium } from './terreno';
import { FonteVetorial, type Limites } from './vetorial';

/** Avisos e estados que o 3D devolve ao componente. */
export interface Eventos3d {
  aviso(msg: string | null): void;
  giro(ativo: boolean): void;
}

type Slot = 'usoSolo' | 'protegidas' | 'mascara' | 'coropletico' | 'setores' | 'regioes' | 'selecao' | 'rodovias';
type Grupo = 'abaixo' | 'mascara' | 'coropletico' | 'acima';
/**
 * Camadas de imagem acima da base, de baixo para cima, e os desenhos de cada uma (também de baixo para cima).
 * Poucas camadas: cada uma é mais uma textura misturada em todo pixel do globo. O coroplético fica sozinho
 * porque a opacidade dele muda ao entrar num município; a máscara, porque some vista do espaço.
 */
const GRUPOS: [Grupo, Slot[]][] = [
  ['abaixo', ['usoSolo', 'protegidas']],
  ['mascara', ['mascara']],
  ['coropletico', ['coropletico']],
  ['acima', ['setores', 'regioes', 'selecao', 'rodovias']],
];
const GRUPO_DO_SLOT = new Map<Slot, Grupo>(GRUPOS.flatMap(([g, slots]) => slots.map((s) => [s, g] as [Slot, Grupo])));
type ParteSlot = Parte & { osm?: boolean };

const LIMITES_MASCARA: Limites = { oeste: -62, sul: -32, leste: -30, norte: -6 };
/** Abaixo desta altura (m) entram os prédios do Google e o globo (com o coroplético) sai. */
const ALTURA_GOOGLE = 6_000;
/** Acima desta altura a máscara fora de MG some (visão do espaço). */
const ALTURA_MASCARA = 3_000_000;
/** Altitude média de MG, usada enquanto o relevo do alvo ainda não carregou. */
const ALTITUDE_PADRAO = 750;
const INCLINACAO_PADRAO = 55;
const CORES = new Map<string, string>(CATEGORIAS.map((c) => [c.slug, c.cor]));
const SVG_PERTO =
  '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><circle cx="12" cy="12" r="3.2" fill="#1565c0"/><circle cx="12" cy="12" r="7" fill="none" stroke="#1565c0" stroke-width="2"/><path d="M12 1.5v4M12 18.5v4M1.5 12h4M18.5 12h4" stroke="#1565c0" stroke-width="2" stroke-linecap="round"/></svg>';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, classe?: string, texto?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (classe) e.className = classe;
  if (texto !== undefined) e.textContent = texto;
  return e;
}

/** Encapsula o CesiumJS (só no navegador). Mesma interface do 2D (ADR 0011). */
export class Mapa3dController implements ControladorMapa {
  private viewer!: CesiumNS.Viewer;
  private handler!: CesiumNS.ScreenSpaceEventHandler;
  private readonly partes = new Map<Slot, ParteSlot>();
  private readonly camadas = new Map<Grupo, CesiumNS.ImageryLayer>();
  private base: CesiumNS.ImageryLayer | null = null;
  private municipios!: FonteVetorial;
  private regioesFonte!: FonteVetorial;
  private setoresFonte: FonteVetorial | null = null;
  private readonly fontesOsm = new Map<keyof CamadasOsm, Promise<FonteVetorial | null>>();
  private estab!: CesiumNS.CustomDataSource;
  private perto!: CesiumNS.CustomDataSource;
  private extras!: CesiumNS.CustomDataSource;
  /** Ruas a pé: um único primitivo no chão, uma instância (com cor própria) por trecho. */
  private caminhada: CesiumNS.GroundPolylinePrimitive | null = null;
  private readonly posicoes = new Map<string, [number, number]>();
  private selecionado: string | null = null;

  private ctx3d!: Contexto3d;
  private tema: { prop: string; quebras: readonly number[]; cores: readonly string[] } | null = null;
  private emMunicipio = false;
  private emPerto = false;
  private emPesquisa = false;
  private escolhendo = false;
  private setoresLigados = false;
  private camadasOsm: CamadasOsm = { rodovias: false, protegidas: false, usoSolo: false };

  private osmPredios: CesiumNS.Cesium3DTileset | null = null;
  private google: CesiumNS.Cesium3DTileset | null = null;
  private osmFalhou = false;
  private googleFalhou = false;
  private carregandoPredios = false;

  private popup: HTMLElement | null = null;
  private popupPos: CesiumNS.Cartesian3 | null = null;
  private dica!: HTMLElement;
  private bussola!: HTMLElement;
  private readonly dom: HTMLElement[] = [];
  private removerTick: (() => void) | null = null;
  private girando = false;
  /** O app já pediu um enquadramento (cancela o voo de abertura). */
  private cameraPedida = false;
  private agendado = false;
  /** Câmera em movimento (arrasto, zoom, voo): o hover espera parar. */
  private cameraMovendo = false;
  private destruido = false;
  private readonly movel = ehMovel();
  private readonly comHover = matchMedia('(hover: hover)').matches;

  private constructor(
    private readonly C: Cesium,
    private readonly container: HTMLElement,
    private readonly acoes: AcoesMapa,
    private readonly eventos: Eventos3d,
  ) {}

  static async criar(
    container: HTMLElement,
    acoes: AcoesMapa,
    eventos: Eventos3d,
    ctx: Contexto3d,
    vista: Vista | null,
  ): Promise<Mapa3dController> {
    const C = await carregarCesium();
    const c = new Mapa3dController(C, container, acoes, eventos);
    await c.iniciar(ctx, vista);
    return c;
  }

  // --- início ------------------------------------------------------------------------------------

  private async iniciar(ctx: Contexto3d, vista: Vista | null): Promise<void> {
    const C = this.C;
    this.ctx3d = ctx;
    if (ctx.ionToken) C.Ion.defaultAccessToken = ctx.ionToken;
    const origem = location.origin;
    [this.municipios, this.regioesFonte, this.setoresFonte] = await Promise.all([
      FonteVetorial.abrir(`${origem}/tiles/municipios.pmtiles`, ['municipios']),
      FonteVetorial.abrir(`${origem}/tiles/regioes.pmtiles`, ['regioes', 'macros']),
      FonteVetorial.abrir(`${origem}/tiles/setores.pmtiles`, ['setores']).catch(() => null),
    ]);

    const alvo = this.anexar(el('div', 'cesium-alvo'));
    const creditos = this.anexar(el('div', 'creditos-3d'));
    this.viewer = new C.Viewer(alvo, {
      baseLayer: false,
      baseLayerPicker: false,
      geocoder: false,
      homeButton: false,
      sceneModePicker: false,
      navigationHelpButton: false,
      animation: false,
      timeline: false,
      fullscreenButton: false,
      infoBox: false,
      selectionIndicator: false,
      vrButton: false,
      creditContainer: creditos,
      // Só redesenha quando algo muda: economiza bateria e GPU no celular.
      requestRenderMode: true,
      maximumRenderTimeChange: Infinity,
      msaaSamples: this.movel ? 1 : 4,
      ...(ctx.ionToken
        ? { terrain: C.Terrain.fromWorldTerrain({ requestVertexNormals: true, requestWaterMask: !this.movel }) }
        : { terrainProvider: criarTerrenoTerrarium(C) }),
    });
    const s = this.viewer.scene;
    s.globe.depthTestAgainstTerrain = true;
    // Sem prédios do Google, nada de leitura de profundidade: o controle de câmera faria um readPixels
    // (que espera a GPU) a cada quadro de zoom/arrasto, e o hover também. O raio contra o relevo basta.
    s.useDepthPicking = false;
    s.globe.baseColor = C.Color.fromCssColorString('#dfe6ea');
    s.globe.maximumScreenSpaceError = this.movel ? 3 : 2;
    s.globe.tileCacheSize = this.movel ? 60 : 200;
    s.globe.preloadSiblings = false;
    s.fog.enabled = true;
    s.postProcessStages.fxaa.enabled = !this.movel;
    s.screenSpaceCameraController.minimumZoomDistance = 25;
    s.screenSpaceCameraController.maximumZoomDistance = 30_000_000;
    this.viewer.clock.shouldAnimate = false;

    this.trocarBase();
    this.colocar('mascara', { fonte: this.municipios, desenhar: desenho.mascara });
    this.colocar('regioes', { fonte: this.regioesFonte, desenhar: desenho.regioes });

    this.estab = new C.CustomDataSource('estab');
    this.configurarClusters();
    this.perto = new C.CustomDataSource('perto');
    this.extras = new C.CustomDataSource('extras');
    await Promise.all([
      this.viewer.dataSources.add(this.estab),
      this.viewer.dataSources.add(this.extras),
      this.viewer.dataSources.add(this.perto),
    ]);

    this.criarControles();
    this.ligarInteracao();
    this.definirOpcoes3d(ctx);
    this.posicaoInicial(vista);
    this.acoes.pronto();
  }

  private anexar<T extends HTMLElement>(e: T): T {
    this.container.append(e);
    this.dom.push(e);
    return e;
  }

  private posicaoInicial(vista: Vista | null): void {
    const reduzir = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (vista) {
      // Vem do 2D: começa igual (de cima) e inclina para mostrar o relevo.
      this.irPara({ ...vista, inclinacao: 0 }, false);
      this.irPara({ ...vista, inclinacao: Math.max(vista.inclinacao, INCLINACAO_PADRAO) }, !reduzir);
      return;
    }
    const mg: BBox = [-51.05, -22.93, -39.85, -14.22];
    if (reduzir) {
      this.enquadrar(mg, { top: 0, right: 0, bottom: 0, left: 0 }, false);
      return;
    }
    this.viewer.camera.setView({ destination: this.C.Cartesian3.fromDegrees(-46, -17, 22_000_000) });
    // Abertura do espaço até MG, a não ser que o app já tenha pedido outro enquadramento (URL de município etc.).
    setTimeout(() => {
      if (!this.destruido && !this.cameraPedida) this.enquadrar(mg, { top: 0, right: 0, bottom: 0, left: 0 });
    }, 300);
  }

  // --- camadas de imagem -------------------------------------------------------------------------

  /** Põe (ou tira, com `null`) o desenho do slot e remonta a camada do grupo dele. */
  private colocar(slot: Slot, parte: ParteSlot | null): void {
    if (parte) this.partes.set(slot, parte);
    else this.partes.delete(slot);
    this.montar(GRUPO_DO_SLOT.get(slot)!);
  }

  private montar(grupo: Grupo): void {
    const slots = GRUPOS.find(([g]) => g === grupo)![1];
    const partes = slots.flatMap((s) => this.partes.get(s) ?? []);
    let nova: CesiumNS.ImageryLayer | null = null;
    if (partes.length) {
      const provedor = criarProvedor(this.C, {
        partes,
        credito: partes.some((p) => p.osm) ? '© OpenStreetMap' : undefined,
        ...(grupo === 'mascara'
          ? {
              limites: LIMITES_MASCARA,
              foraDaFonte: (g: CanvasRenderingContext2D) => {
                g.fillStyle = desenho.COR_MASCARA;
                g.fillRect(0, 0, 256, 256);
              },
            }
          : {}),
      });
      nova = new this.C.ImageryLayer(provedor, { alpha: grupo === 'coropletico' ? this.opacidadeMunicipios() : 1 });
      if (grupo === 'mascara') nova.show = this.viewer.camera.positionCartographic.height < ALTURA_MASCARA;
    }
    this.trocarCamada(grupo, nova);
  }

  /**
   * Troca a camada do grupo. A nova entra logo acima da antiga, que só sai quando os tiles novos chegam
   * (senão o desenho piscaria a cada mudança de seleção, tema ou camada).
   */
  private trocarCamada(grupo: Grupo, nova: CesiumNS.ImageryLayer | null): void {
    const camadas = this.viewer.imageryLayers;
    const antiga = this.camadas.get(grupo);
    if (nova) {
      let indice: number;
      if (antiga) indice = camadas.indexOf(antiga) + 1;
      else {
        const abaixo = GRUPOS.slice(0, GRUPOS.findIndex(([g]) => g === grupo))
          .map(([g]) => this.camadas.get(g))
          .filter((c): c is CesiumNS.ImageryLayer => Boolean(c));
        const referencia = abaixo.at(-1) ?? this.base;
        indice = referencia ? camadas.indexOf(referencia) + 1 : 0;
      }
      camadas.add(nova, indice);
      this.camadas.set(grupo, nova);
    } else {
      this.camadas.delete(grupo);
    }
    if (antiga) {
      if (nova) this.removerQuandoCarregar(antiga);
      else camadas.remove(antiga, true);
    }
    this.render();
  }

  private removerQuandoCarregar(antiga: CesiumNS.ImageryLayer): void {
    const globo = this.viewer.scene.globe;
    let carregando = false;
    let feito = false;
    const tirar = () => {
      if (feito) return;
      feito = true;
      ouvinte();
      clearTimeout(limite);
      if (this.destruido || !this.viewer.imageryLayers.contains(antiga)) return;
      this.viewer.imageryLayers.remove(antiga, true);
      this.render();
    };
    const ouvinte = globo.tileLoadProgressEvent.addEventListener((fila: number) => {
      if (fila > 0) carregando = true;
      else if (carregando) tirar();
    });
    const limite = setTimeout(tirar, 2500);
  }

  private trocarBase(): void {
    const C = this.C;
    const camadas = this.viewer.imageryLayers;
    if (this.base) camadas.remove(this.base, true);
    const satelite = this.ctx3d.opcoes.base === 'satelite';
    if (this.ctx3d.ionToken) {
      this.base = C.ImageryLayer.fromProviderAsync(
        C.createWorldImageryAsync({
          style: satelite ? C.IonWorldImageryStyle.AERIAL_WITH_LABELS : C.IonWorldImageryStyle.ROAD,
        }),
      );
    } else {
      this.base = new C.ImageryLayer(
        satelite
          ? new C.UrlTemplateImageryProvider({
              url: 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2023_3857/default/g/{z}/{y}/{x}.jpg',
              maximumLevel: 15,
              credit: new C.Credit('Sentinel-2 cloudless 2023 por EOX IT Services GmbH (dados Copernicus Sentinel modificados)'),
            })
          : new C.UrlTemplateImageryProvider({
              url: 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png',
              subdomains: 'abcd',
              maximumLevel: 19,
              credit: new C.Credit('© colaboradores do OpenStreetMap © CARTO'),
            }),
      );
    }
    camadas.add(this.base, 0);
    this.render();
  }

  private atualizarCoropletico(): void {
    if (!this.tema) return;
    const { prop, quebras, cores } = this.tema;
    this.colocar('coropletico', { fonte: this.municipios, desenhar: desenho.coropletico(prop, quebras, cores) });
  }

  private opacidadeMunicipios(): number {
    return this.emMunicipio || this.emPerto ? 0.06 : this.emPesquisa ? 0.45 : 0.72;
  }

  private atualizarOpacidade(): void {
    const c = this.camadas.get('coropletico');
    if (c) c.alpha = this.opacidadeMunicipios();
    this.render();
  }

  private fonteOsm(nome: keyof CamadasOsm): Promise<FonteVetorial | null> {
    let p = this.fontesOsm.get(nome);
    if (!p) {
      const t = TILES_OSM[nome];
      p = FonteVetorial.abrir(`${location.origin}/tiles/${t.arquivo}`, [t.camada]).catch(() => {
        this.eventos.aviso('Uma camada do OpenStreetMap não está disponível neste servidor.');
        return null;
      });
      this.fontesOsm.set(nome, p);
    }
    return p;
  }

  // --- prédios, relevo e luz ---------------------------------------------------------------------

  definirOpcoes3d(ctx: Contexto3d): void {
    const anterior = this.ctx3d;
    this.ctx3d = ctx;
    if (anterior.opcoes.base !== ctx.opcoes.base) this.trocarBase();
    this.viewer.scene.verticalExaggeration = ctx.opcoes.exagero;
    this.aplicarLuz();
    void this.atualizarPredios();
    this.render();
  }

  private aplicarLuz(): void {
    const C = this.C;
    const o = this.ctx3d.opcoes;
    // Sem a luz do sol, fixa 13 h para os prédios nunca ficarem no escuro.
    const hora = o.luzSolar ? o.hora : 13;
    const hoje = new Date();
    const utc = Date.UTC(hoje.getFullYear(), hoje.getMonth(), hoje.getDate(), Math.floor(hora) + 3, Math.round((hora % 1) * 60));
    this.viewer.clock.currentTime = C.JulianDate.fromDate(new Date(utc));
    this.viewer.scene.globe.enableLighting = o.luzSolar;
    const sombras = o.luzSolar && !this.movel;
    this.viewer.shadows = sombras;
    this.viewer.terrainShadows = sombras ? C.ShadowMode.RECEIVE_ONLY : C.ShadowMode.DISABLED;
  }

  private async atualizarPredios(): Promise<void> {
    const C = this.C;
    const { versao, ionToken, opcoes } = this.ctx3d;
    const querPredios = Boolean(ionToken) && opcoes.predios;
    const querGoogle = querPredios && versao === 'completa';
    if (this.carregandoPredios) return;
    this.carregandoPredios = true;
    try {
      if (querGoogle && !this.google && !this.googleFalhou) {
        try {
          this.google = await C.createGooglePhotorealistic3DTileset(
            { onlyUsingWithGoogleGeocoder: true },
            { maximumScreenSpaceError: this.movel ? 24 : 16, cacheBytes: (this.movel ? 256 : 768) * 1024 * 1024 },
          );
          if (this.destruido) return;
          this.viewer.scene.primitives.add(this.google);
          this.google.allTilesLoaded.addEventListener(() => this.alternarGlobo());
        } catch {
          this.googleFalhou = true;
          this.eventos.aviso('Prédios fotorrealistas do Google indisponíveis (ative-os na conta do Cesium ion). Mostrando OSM Buildings.');
        }
      }
      const usarGoogle = querGoogle && Boolean(this.google);
      const querOsm = querPredios && !usarGoogle;
      if (querOsm && !this.osmPredios && !this.osmFalhou) {
        try {
          this.osmPredios = await C.createOsmBuildingsAsync();
          if (this.destruido) return;
          this.osmPredios.maximumScreenSpaceError = this.movel ? 24 : 16;
          this.viewer.scene.primitives.add(this.osmPredios);
        } catch {
          this.osmFalhou = true;
          this.eventos.aviso('Prédios 3D (OSM Buildings) indisponíveis.');
        }
      }
      if (this.osmPredios) this.osmPredios.show = querOsm;
      this.alternarGlobo();
    } finally {
      this.carregandoPredios = false;
    }
    // A opção pode ter mudado enquanto carregava.
    const agora = this.ctx3d;
    if (agora.versao !== versao || agora.opcoes.predios !== opcoes.predios) void this.atualizarPredios();
  }

  /** Com os prédios do Google perto do chão, esconde o globo (o tileset do Google já tem o terreno). */
  private alternarGlobo(): void {
    const usarGoogle =
      Boolean(this.google) && this.ctx3d.versao === 'completa' && this.ctx3d.opcoes.predios && Boolean(this.ctx3d.ionToken);
    const perto = this.viewer.camera.positionCartographic.height < ALTURA_GOOGLE;
    const google = usarGoogle && perto;
    if (this.google) this.google.show = google;
    // O globo só sai quando os tiles do Google já cobrem a vista (senão a tela fica preta enquanto
    // carregam). Depois de sair, fica fora até a câmera subir, para não piscar a cada tile novo.
    const globoFora = !this.viewer.scene.globe.show;
    const esconderGlobo = google && (globoFora || Boolean(this.google?.tilesLoaded));
    if (this.viewer.scene.globe.show === esconderGlobo) {
      this.viewer.scene.globe.show = !esconderGlobo;
      // Sem globo, a câmera e o clique só acham o chão pela profundidade dos tiles do Google.
      this.viewer.scene.useDepthPicking = esconderGlobo;
      this.render();
    }
  }

  // --- interação ---------------------------------------------------------------------------------

  private ligarInteracao(): void {
    const C = this.C;
    const s = this.viewer.scene;
    this.handler = new C.ScreenSpaceEventHandler(s.canvas);
    this.handler.setInputAction((e: { position: CesiumNS.Cartesian2 }) => void this.clique(e.position), C.ScreenSpaceEventType.LEFT_CLICK);
    if (this.comHover) {
      let ultimo = 0;
      this.handler.setInputAction((e: { endPosition: CesiumNS.Cartesian2 }) => {
        const agora = performance.now();
        if (agora - ultimo < 120) return;
        ultimo = agora;
        void this.passarMouse(e.endPosition);
      }, C.ScreenSpaceEventType.MOUSE_MOVE);
    }
    const parar = () => this.girar(false);
    for (const t of [C.ScreenSpaceEventType.LEFT_DOWN, C.ScreenSpaceEventType.RIGHT_DOWN, C.ScreenSpaceEventType.MIDDLE_DOWN, C.ScreenSpaceEventType.WHEEL, C.ScreenSpaceEventType.PINCH_START]) {
      this.handler.setInputAction(parar, t);
    }

    const cam = this.viewer.camera;
    cam.percentageChanged = 0.02;
    cam.changed.addEventListener(() => this.agendarCamera());
    cam.moveStart.addEventListener(() => {
      this.cameraMovendo = true;
      this.dica.hidden = true;
    });
    cam.moveEnd.addEventListener(() => (this.cameraMovendo = false));
    s.postRender.addEventListener(() => this.posicionarPopup());
    this.dica = this.anexar(el('div', 'dica-3d'));
    this.dica.hidden = true;
  }

  private agendarCamera(): void {
    if (this.agendado) return;
    this.agendado = true;
    requestAnimationFrame(() => {
      this.agendado = false;
      if (this.destruido) return;
      this.acoes.zoomMudou(this.zoomAtual());
      this.alternarGlobo();
      const mascara = this.camadas.get('mascara');
      if (mascara) mascara.show = this.viewer.camera.positionCartographic.height < ALTURA_MASCARA;
      this.bussola.style.transform = `rotate(${-this.C.Math.toDegrees(this.viewer.camera.heading)}deg)`;
    });
  }

  private async clique(pos: CesiumNS.Cartesian2): Promise<void> {
    const C = this.C;
    if (this.escolhendo) {
      const ll = this.lonLatNaTela(pos);
      if (ll) this.acoes.pontoTocado(ll.lat, ll.lon);
      return;
    }
    const pego = this.viewer.scene.pick(pos) as { id?: unknown } | undefined;
    const id = pego?.id;
    if (Array.isArray(id) && id.length) {
      this.expandirCluster(id as CesiumNS.Entity[]);
      return;
    }
    if (id instanceof C.Entity) {
      const cnes = id.properties?.['cnes']?.getValue(C.JulianDate.now());
      if (cnes) {
        this.fecharPopup();
        this.acoes.abrirEstabelecimento(String(cnes));
        return;
      }
    }
    const ll = this.lonLatNaTela(pos);
    if (!ll) {
      this.fecharPopup();
      return;
    }
    const z = this.zoomAtual();
    if (this.setoresVisiveis() && this.setoresFonte) {
      const p = await this.setoresFonte.consultar('setores', ll.lon, ll.lat, Math.max(z, ZOOM_MINIMO_SETORES));
      if (p) {
        this.abrirPopup(ll, conteudoPopupSetor(p));
        return;
      }
    }
    if (this.emMunicipio) {
      this.fecharPopup();
      return;
    }
    const p = await this.municipios.consultar('municipios', ll.lon, ll.lat, z);
    if (!p) {
      this.fecharPopup();
      return;
    }
    this.abrirPopup(
      ll,
      conteudoPopupMunicipio(p, (cd) => {
        this.fecharPopup();
        this.acoes.verEstabelecimentos(cd);
      }),
    );
  }

  private async passarMouse(pos: CesiumNS.Cartesian2): Promise<void> {
    if (this.cameraMovendo || this.emMunicipio || this.escolhendo || this.setoresVisiveis() || this.popup) {
      this.dica.hidden = true;
      return;
    }
    // scene.pick redesenha a cena num buffer à parte e lê a GPU: só vale a pena se houver pontos na tela.
    const temPontos = this.estab.entities.values.length + this.perto.entities.values.length + this.extras.entities.values.length > 0;
    const pego = temPontos ? (this.viewer.scene.pick(pos) as { id?: unknown } | undefined) : undefined;
    const canvas = this.viewer.scene.canvas;
    canvas.style.cursor = pego?.id ? 'pointer' : '';
    if (pego?.id) {
      this.dica.hidden = true;
      return;
    }
    const ll = this.lonLatNaTela(pos);
    const p = ll ? await this.municipios.consultar('municipios', ll.lon, ll.lat, this.zoomAtual()) : null;
    const nome = p?.['nome'];
    if (!nome) {
      this.dica.hidden = true;
      return;
    }
    this.dica.textContent = String(nome);
    this.dica.style.left = `${pos.x + 14}px`;
    this.dica.style.top = `${pos.y + 14}px`;
    this.dica.hidden = false;
  }

  private expandirCluster(entidades: CesiumNS.Entity[]): void {
    const agora = this.C.JulianDate.now();
    const ll = entidades
      .map((e) => e.position?.getValue(agora))
      .filter((p): p is CesiumNS.Cartesian3 => Boolean(p))
      .map((p) => this.C.Cartographic.fromCartesian(p));
    if (!ll.length) return;
    const lons = ll.map((c) => this.C.Math.toDegrees(c.longitude));
    const lats = ll.map((c) => this.C.Math.toDegrees(c.latitude));
    const bbox: BBox = [Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)];
    this.enquadrarComZoomMaximo(bbox, { top: 40, right: 40, bottom: 40, left: 40 }, 16);
  }

  private abrirPopup(ll: { lon: number; lat: number; alt: number }, conteudo: HTMLElement): void {
    this.fecharPopup();
    this.dica.hidden = true;
    const caixa = el('div', 'popup-3d');
    const fechar = el('button', 'popup-3d-fechar', '×');
    fechar.type = 'button';
    fechar.setAttribute('aria-label', 'Fechar');
    fechar.addEventListener('click', () => this.fecharPopup());
    caixa.append(fechar, conteudo);
    this.container.append(caixa);
    this.popup = caixa;
    this.popupPos = this.C.Cartesian3.fromDegrees(ll.lon, ll.lat, ll.alt);
    this.posicionarPopup();
  }

  private fecharPopup(): void {
    this.popup?.remove();
    this.popup = null;
    this.popupPos = null;
  }

  private posicionarPopup(): void {
    if (!this.popup || !this.popupPos) return;
    const p = this.C.SceneTransforms.worldToWindowCoordinates(this.viewer.scene, this.popupPos);
    if (!p) {
      this.popup.style.visibility = 'hidden';
      return;
    }
    this.popup.style.visibility = '';
    this.popup.style.left = `${p.x}px`;
    this.popup.style.top = `${p.y}px`;
  }

  private setoresVisiveis(): boolean {
    return this.setoresLigados && this.zoomAtual() >= ZOOM_MINIMO_SETORES;
  }

  // --- geometria da câmera ----------------------------------------------------------------------

  private render(): void {
    if (!this.destruido) this.viewer.scene.requestRender();
  }

  private get fovy(): number {
    return (this.viewer.camera.frustum as CesiumNS.PerspectiveFrustum).fovy ?? Math.PI / 3;
  }

  private get alturaTela(): number {
    return this.viewer.scene.canvas.clientHeight || 800;
  }

  private lonLatNaTela(pos: CesiumNS.Cartesian2): { lon: number; lat: number; alt: number } | null {
    const C = this.C;
    const s = this.viewer.scene;
    let p: CesiumNS.Cartesian3 | undefined;
    if (s.pickPositionSupported) p = s.pickPosition(pos);
    if (!p && s.globe.show) {
      const raio = s.camera.getPickRay(pos);
      p = raio ? s.globe.pick(raio, s) : undefined;
    }
    p ??= s.camera.pickEllipsoid(pos);
    if (!p) return null;
    const c = C.Cartographic.fromCartesian(p);
    if (!c) return null;
    return { lon: C.Math.toDegrees(c.longitude), lat: C.Math.toDegrees(c.latitude), alt: c.height };
  }

  /** Ponto do chão no centro da tela (ou abaixo da câmera, se o centro olha para o céu). */
  private centroNoChao(): CesiumNS.Cartesian3 {
    const C = this.C;
    const canvas = this.viewer.scene.canvas;
    const meio = new C.Cartesian2(canvas.clientWidth / 2, canvas.clientHeight / 2);
    const s = this.viewer.scene;
    let p: CesiumNS.Cartesian3 | undefined;
    if (s.globe.show) {
      const raio = s.camera.getPickRay(meio);
      p = raio ? s.globe.pick(raio, s) : undefined;
    } else if (s.pickPositionSupported) {
      p = s.pickPosition(meio);
    }
    p ??= s.camera.pickEllipsoid(meio);
    if (p) return p;
    const c = s.camera.positionCartographic;
    return C.Cartesian3.fromRadians(c.longitude, c.latitude, 0);
  }

  private distanciaAtual(): number {
    return this.C.Cartesian3.distance(this.viewer.camera.positionWC, this.centroNoChao());
  }

  private zoomAtual(): number {
    const c = this.C.Cartographic.fromCartesian(this.centroNoChao());
    const lat = c ? this.C.Math.toDegrees(c.latitude) : -19;
    return zoomDaDistancia(this.distanciaAtual(), lat, this.alturaTela, this.fovy);
  }

  private alturaDoChao(lon: number, lat: number): number {
    const h = this.viewer.scene.globe.getHeight(this.C.Cartographic.fromDegrees(lon, lat));
    return h ?? (lon > -52 && lon < -39 && lat > -23.5 && lat < -14 ? ALTITUDE_PADRAO : 0);
  }

  /** Olha para (lon, lat) a `distancia` metros, com rumo e inclinação em graus. */
  private olhar(lon: number, lat: number, distancia: number, rumo: number, inclinacao: number, animar: boolean): void {
    const C = this.C;
    this.cameraPedida = true;
    const alvo = C.Cartesian3.fromDegrees(lon, lat, this.alturaDoChao(lon, lat) * this.viewer.scene.verticalExaggeration);
    const pitch = -C.Math.toRadians(90 - Math.min(Math.max(inclinacao, 0), 80));
    const offset = new C.HeadingPitchRange(C.Math.toRadians(rumo), Math.min(pitch, -0.05), Math.max(distancia, 60));
    this.viewer.camera.flyToBoundingSphere(new C.BoundingSphere(alvo, 0), {
      offset,
      duration: animar ? 1.6 : 0,
    });
    this.render();
  }

  private rumoAtual(): number {
    return this.C.Math.toDegrees(this.viewer.camera.heading);
  }

  private inclinacaoAtual(): number {
    return Math.min(80, Math.max(0, 90 + this.C.Math.toDegrees(this.viewer.camera.pitch)));
  }

  private enquadrarComZoomMaximo(bbox: BBox, folgas: Folgas, zoomMax: number, animar = true): void {
    const canvas = this.viewer.scene.canvas;
    const latC = (bbox[1] + bbox[3]) / 2;
    const e = enquadramento(bbox, canvas.clientWidth, canvas.clientHeight, folgas, metrosPorPixel(zoomMax, latC));
    // Inclinado, o fundo da cena encolhe: aumenta um pouco a distância.
    const distancia = ((e.mpp * this.alturaTela) / 2 / Math.tan(this.fovy / 2)) * 1.12;
    this.olhar(e.lon, e.lat, distancia, this.rumoAtual(), INCLINACAO_PADRAO, animar);
  }

  // --- API do ControladorMapa --------------------------------------------------------------------

  aplicarTema(tema: Tema, quebras: readonly number[]): void {
    this.tema = { prop: tema.prop, quebras: [...quebras], cores: tema.cores };
    this.atualizarCoropletico();
  }

  definirMunicipio(cd: string | null): void {
    this.emMunicipio = cd !== null;
    this.fecharPopup();
    this.dica.hidden = true;
    this.atualizarOpacidade();
    this.colocar('selecao', cd ? { fonte: this.municipios, desenhar: desenho.selecao(cd) } : null);
  }

  definirPertoAtivo(ativo: boolean): void {
    this.emPerto = ativo;
    this.atualizarOpacidade();
  }

  definirPesquisaAtiva(ativa: boolean): void {
    this.emPesquisa = ativa;
    this.atualizarOpacidade();
  }

  private configurarClusters(): void {
    const C = this.C;
    const cl = this.estab.clustering;
    cl.enabled = true;
    cl.pixelRange = 38;
    cl.minimumClusterSize = 4;
    cl.clusterEvent.addEventListener((entidades: CesiumNS.Entity[], cluster: { billboard: CesiumNS.Billboard; label: CesiumNS.Label; point: CesiumNS.PointPrimitive }) => {
      const img = icones.cluster(entidades.length);
      cluster.label.show = false;
      cluster.point.show = false;
      cluster.billboard.show = true;
      cluster.billboard.image = img as unknown as string;
      cluster.billboard.width = icones.tamanho(img);
      cluster.billboard.height = icones.tamanho(img);
      cluster.billboard.verticalOrigin = C.VerticalOrigin.CENTER;
      cluster.billboard.disableDepthTestDistance = Number.POSITIVE_INFINITY;
      cluster.billboard.id = entidades;
    });
  }

  private billboard(img: HTMLCanvasElement, extra: Partial<CesiumNS.BillboardGraphics.ConstructorOptions> = {}): CesiumNS.BillboardGraphics.ConstructorOptions {
    const C = this.C;
    return {
      image: img as unknown as string,
      width: icones.tamanho(img),
      height: icones.tamanho(img),
      heightReference: C.HeightReference.CLAMP_TO_GROUND,
      disableDepthTestDistance: Number.POSITIVE_INFINITY,
      verticalOrigin: C.VerticalOrigin.CENTER,
      ...extra,
    };
  }

  definirPontos(features: PontoFeature[]): void {
    const C = this.C;
    const ents = this.estab.entities;
    ents.suspendEvents();
    ents.removeAll();
    this.posicoes.clear();
    const escala = new C.NearFarScalar(1_500, 1.2, 1_500_000, 0.75);
    for (const f of features) {
      const [lon, lat] = f.geometry.coordinates;
      const p = f.properties;
      this.posicoes.set(p.cnes, [lon, lat]);
      ents.add({
        name: p.nome,
        position: C.Cartesian3.fromDegrees(lon, lat),
        billboard: this.billboard(icones.ponto(CORES.get(p.categoria) ?? '#555555'), { scaleByDistance: escala }),
        properties: { cnes: p.cnes },
      });
    }
    ents.resumeEvents();
    this.atualizarSelecionado();
    this.render();
  }

  definirSelecionado(cnes: string | null): void {
    this.selecionado = cnes;
    this.atualizarSelecionado();
  }

  private atualizarSelecionado(): void {
    const pos = this.selecionado ? this.posicoes.get(this.selecionado) : undefined;
    this.marcador('selecao', pos ? { lon: pos[0], lat: pos[1] } : null, icones.anelSelecao());
  }

  /** Entidade única do conjunto "extras" (usuário, toque, seleção, rua). */
  private marcador(
    id: string,
    p: { lon: number; lat: number } | null,
    img: HTMLCanvasElement,
    extra: Partial<CesiumNS.BillboardGraphics.ConstructorOptions> = {},
  ): void {
    const C = this.C;
    const ents = this.extras.entities;
    const atual = ents.getById(id);
    if (atual) ents.remove(atual);
    if (p) ents.add({ id, position: C.Cartesian3.fromDegrees(p.lon, p.lat), billboard: this.billboard(img, extra) });
    this.render();
  }

  enquadrar(bbox: BBox, folgas: Folgas, animar = true): void {
    this.enquadrarComZoomMaximo(bbox, folgas, 15, animar);
  }

  focar(lon: number, lat: number, folgas: Folgas): void {
    const canvas = this.viewer.scene.canvas;
    const distancia = Math.min(this.distanciaAtual(), distanciaDoZoom(16, lat, this.alturaTela, this.fovy));
    const mpp = (2 * distancia * Math.tan(this.fovy / 2)) / this.alturaTela;
    const e = enquadramento([lon, lat, lon, lat], canvas.clientWidth, canvas.clientHeight, folgas, mpp);
    this.olhar(e.lon, e.lat, distancia, this.rumoAtual(), Math.max(this.inclinacaoAtual(), 45), true);
  }

  definirSetores(ligado: boolean): void {
    this.setoresLigados = ligado;
    const fonte = this.setoresFonte;
    // Nível do Cesium (256 px) = zoom do MapLibre + 1.
    this.colocar('setores', ligado && fonte ? { fonte, desenhar: desenho.setores, alfa: 0.72, nivelMinimoVisivel: ZOOM_MINIMO_SETORES + 1 } : null);
  }

  aproximarAte(zoom: number, folgas: Folgas): void {
    if (this.zoomAtual() >= zoom) return;
    const c = this.C.Cartographic.fromCartesian(this.centroNoChao());
    const lon = this.C.Math.toDegrees(c.longitude);
    const lat = this.C.Math.toDegrees(c.latitude);
    void folgas;
    this.olhar(lon, lat, distanciaDoZoom(zoom, lat, this.alturaTela, this.fovy), this.rumoAtual(), this.inclinacaoAtual(), true);
  }

  definirCirculoRaio(centro: { lat: number; lon: number } | null, raioKm: number): void {
    const C = this.C;
    const ents = this.extras.entities;
    for (const id of ['raio', 'raio-borda']) {
      const e = ents.getById(id);
      if (e) ents.remove(e);
    }
    if (centro) {
      const r = raioKm * 1000;
      ents.add({
        id: 'raio',
        position: C.Cartesian3.fromDegrees(centro.lon, centro.lat),
        ellipse: {
          semiMajorAxis: r,
          semiMinorAxis: r,
          material: C.Color.fromCssColorString('#1565c0').withAlpha(0.12),
          classificationType: C.ClassificationType.BOTH,
        },
      });
      const anel = circuloGeoJSON(centro, r, 96).geometry.coordinates[0];
      ents.add({
        id: 'raio-borda',
        polyline: {
          positions: C.Cartesian3.fromDegreesArray(anel.flat()),
          width: 2.5,
          clampToGround: true,
          material: C.Color.fromCssColorString('#1565c0').withAlpha(0.9),
          classificationType: C.ClassificationType.BOTH,
        },
      });
    }
    this.render();
  }

  definirPerto(itens: ItemPerto[]): void {
    const C = this.C;
    const ents = this.perto.entities;
    ents.suspendEvents();
    ents.removeAll();
    itens.forEach((p, i) => {
      this.posicoes.set(p.cnes, [p.lon, p.lat]);
      ents.add({
        position: C.Cartesian3.fromDegrees(p.lon, p.lat),
        billboard: this.billboard(icones.numerado(CORES.get(p.categoria) ?? '#555555', i + 1)),
        properties: { cnes: p.cnes },
      });
    });
    ents.resumeEvents();
    this.atualizarSelecionado();
    this.render();
  }

  definirUsuario(p: { lat: number; lon: number } | null): void {
    this.marcador('usuario', p, icones.usuario());
  }

  definirToque(p: { lat: number; lon: number } | null): void {
    this.marcador('toque', p, icones.toque());
  }

  definirEscolha(ativa: boolean): void {
    this.escolhendo = ativa;
    this.viewer.scene.canvas.style.cursor = ativa ? 'crosshair' : '';
    if (ativa) {
      this.fecharPopup();
      this.dica.hidden = true;
    }
  }

  definirCaminhada(trechos: readonly TrechoNoMapa[] | null): void {
    const C = this.C;
    if (this.caminhada) {
      this.viewer.scene.groundPrimitives.remove(this.caminhada); // remove também destrói
      this.caminhada = null;
    }
    const validos = (trechos ?? []).filter((t) => t.coords.length > 1);
    if (validos.length) {
      // Milhares de entidades com clampToGround travariam a cena; um primitivo em lote aguenta.
      this.caminhada = this.viewer.scene.groundPrimitives.add(
        new C.GroundPolylinePrimitive({
          geometryInstances: validos.map(
            (t) =>
              new C.GeometryInstance({
                geometry: new C.GroundPolylineGeometry({ positions: C.Cartesian3.fromDegreesArray(t.coords.flat()), width: 4 }),
                attributes: { color: C.ColorGeometryInstanceAttribute.fromColor(C.Color.fromCssColorString(t.cor)) },
              }),
          ),
          appearance: new C.PolylineColorAppearance(),
          classificationType: C.ClassificationType.BOTH,
        }),
      );
    }
    this.render();
  }

  definirRota(coordenadas: [number, number][] | null): void {
    const C = this.C;
    const ents = this.extras.entities;
    for (const id of ['rota-contorno', 'rota']) {
      const e = ents.getById(id);
      if (e) ents.remove(e);
    }
    if (coordenadas && coordenadas.length > 1) {
      const posicoes = C.Cartesian3.fromDegreesArray(coordenadas.flat());
      const linha = (id: string, cor: string, largura: number, z: number) =>
        ents.add({
          id,
          polyline: {
            positions: posicoes,
            width: largura,
            clampToGround: true,
            zIndex: z,
            material: C.Color.fromCssColorString(cor),
            classificationType: C.ClassificationType.BOTH,
          },
        });
      linha('rota-contorno', '#ffffff', 10, 0);
      linha('rota', '#d81b60', 6, 1);
    }
    this.render();
  }

  enquadrarPontos(coordenadas: [number, number][], folgas: Folgas, maxZoom = 15): void {
    if (!coordenadas.length) return;
    const lons = coordenadas.map((c) => c[0]);
    const lats = coordenadas.map((c) => c[1]);
    this.enquadrarComZoomMaximo([Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)], folgas, maxZoom);
  }

  definirCamadasOsm(camadas: CamadasOsm): void {
    this.camadasOsm = camadas;
    const pares: [keyof CamadasOsm, Slot, desenho.Desenhista][] = [
      ['usoSolo', 'usoSolo', desenho.usoSolo],
      ['protegidas', 'protegidas', desenho.protegidas],
      ['rodovias', 'rodovias', desenho.rodovias],
    ];
    for (const [nome, slot, desenhar] of pares) {
      if (!camadas[nome]) {
        if (this.partes.has(slot)) this.colocar(slot, null);
        continue;
      }
      if (this.partes.has(slot)) continue;
      void this.fonteOsm(nome).then((fonte) => {
        // Ainda ligada e ainda sem camada (o usuário pode ter desligado enquanto carregava).
        if (!fonte || this.destruido || !this.camadasOsm[nome] || this.partes.has(slot)) return;
        this.colocar(slot, { fonte, desenhar, osm: true });
      });
    }
  }

  definirMarcadorRua(p: PontoRua | null): void {
    const C = this.C;
    const rotacao = p?.direcao != null ? -C.Math.toRadians(p.direcao) : 0;
    this.marcador('rua', p, icones.rua(), { rotation: rotacao, alignedAxis: C.Cartesian3.UNIT_Z });
  }

  vista(): Vista {
    const C = this.C;
    const c = C.Cartographic.fromCartesian(this.centroNoChao());
    return {
      lon: C.Math.toDegrees(c.longitude),
      lat: C.Math.toDegrees(c.latitude),
      zoom: this.zoomAtual(),
      rumo: this.rumoAtual(),
      inclinacao: this.inclinacaoAtual(),
    };
  }

  irPara(v: Vista, animar = false): void {
    this.olhar(v.lon, v.lat, distanciaDoZoom(v.zoom, v.lat, this.alturaTela, this.fovy), v.rumo, v.inclinacao, animar);
  }

  /** Gira a câmera em volta do ponto central até o usuário tocar no mapa. */
  girar(ligar: boolean): void {
    if (ligar === this.girando) return;
    const C = this.C;
    const cam = this.viewer.camera;
    this.girando = ligar;
    if (ligar) {
      const alvo = this.centroNoChao();
      const distancia = C.Cartesian3.distance(cam.positionWC, alvo);
      const pitch = Math.min(cam.pitch, -0.35);
      let rumo = cam.heading;
      this.removerTick = this.viewer.clock.onTick.addEventListener(() => {
        rumo += 0.004;
        cam.lookAt(alvo, new C.HeadingPitchRange(rumo, pitch, distancia));
        this.viewer.scene.requestRender();
      });
    } else {
      this.removerTick?.();
      this.removerTick = null;
      cam.lookAtTransform(C.Matrix4.IDENTITY);
    }
    this.eventos.giro(ligar);
  }

  private zoomRelativo(fator: number): void {
    const C = this.C;
    const alvo = this.centroNoChao();
    const cam = this.viewer.camera;
    cam.flyToBoundingSphere(new C.BoundingSphere(alvo, 0), {
      offset: new C.HeadingPitchRange(cam.heading, cam.pitch, C.Cartesian3.distance(cam.positionWC, alvo) * fator),
      duration: 0.4,
    });
  }

  private apontarNorte(): void {
    const C = this.C;
    const alvo = this.centroNoChao();
    const cam = this.viewer.camera;
    cam.flyToBoundingSphere(new C.BoundingSphere(alvo, 0), {
      offset: new C.HeadingPitchRange(0, cam.pitch, C.Cartesian3.distance(cam.positionWC, alvo)),
      duration: 0.6,
    });
  }

  /** Botões no mesmo lugar e estilo dos do 2D (zoom, norte e "perto de mim"). */
  private criarControles(): void {
    const canto = this.anexar(el('div', 'maplibregl-ctrl-top-right controles-3d'));
    const grupo = el('div', 'maplibregl-ctrl maplibregl-ctrl-group');
    const botao = (classe: string, titulo: string, acao: () => void) => {
      const b = el('button', classe);
      b.type = 'button';
      b.title = titulo;
      b.setAttribute('aria-label', titulo);
      const icone = el('span', 'maplibregl-ctrl-icon');
      icone.setAttribute('aria-hidden', 'true');
      b.append(icone);
      b.addEventListener('click', acao);
      grupo.append(b);
      return icone;
    };
    botao('maplibregl-ctrl-zoom-in', 'Aproximar', () => this.zoomRelativo(0.5));
    botao('maplibregl-ctrl-zoom-out', 'Afastar', () => this.zoomRelativo(2));
    this.bussola = botao('maplibregl-ctrl-compass', 'Apontar para o norte', () => this.apontarNorte());
    const perto = el('div', 'maplibregl-ctrl maplibregl-ctrl-group');
    const b = el('button', 'ctrl-perto');
    b.type = 'button';
    b.title = 'Perto de mim';
    b.setAttribute('aria-label', 'Perto de mim: mostrar estabelecimentos próximos à minha localização');
    b.innerHTML = SVG_PERTO;
    b.addEventListener('click', () => this.acoes.pertoDeMim());
    perto.append(b);
    canto.append(grupo, perto);
  }

  redimensionar(): void {
    this.viewer.resize();
    this.render();
  }

  destruir(): void {
    if (this.destruido) return;
    this.girar(false);
    this.destruido = true;
    this.fecharPopup();
    this.handler?.destroy();
    if (this.viewer && !this.viewer.isDestroyed()) this.viewer.destroy();
    for (const e of this.dom) e.remove();
  }
}
