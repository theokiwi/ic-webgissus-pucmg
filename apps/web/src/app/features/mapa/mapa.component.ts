import { classesLegenda } from '../../core/escala';
import { numero, numeroCompacto } from '../../shared/formatadores';
import { LegendaComponent, type ItemLegenda } from '../../shared/legenda.component';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  DOCUMENT,
  effect,
  ElementRef,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { EstadoService } from '../../core/estado.service';
import { PreferenciasMapaService } from '../../core/preferencias-mapa.service';
import { VersaoService } from '../../core/versao.service';
import { RuaComponent } from '../rua/rua.component';
import { RuaService } from '../rua/rua.service';
import type { AcoesMapa, ControladorMapa, EventosMapa } from './controlador';
import { ControlesMapaComponent } from './controles-mapa.component';
import { EscolhaVersaoComponent } from './escolha-versao.component';
import { ZOOM_MINIMO_SETORES } from '../../core/setores';
import { bboxDoCirculo } from '../../core/geojson';
import { BarraComponent, type ItemBarra } from '../../shared/barra.component';
import { BottomSheetComponent, type TamanhoFolha } from '../../shared/bottom-sheet.component';
import { TelaService } from '../../shared/tela.service';
import { FichaComponent } from '../estabelecimento/ficha.component';
import { PainelMunicipioComponent } from '../municipio/painel-municipio.component';
import { PainelPertoComponent } from '../perto/painel-perto.component';
import { MapaController, type Folgas } from './mapa-controller';
import { PainelMgComponent } from './painel-mg.component';

/** MapLibre: 2D e 3D leve. Cesium: 3D completo, com os prédios do Google (ADR 0011). */
type Motor = 'maplibre' | 'cesium';

/** `/?painel=dados`: link das outras páginas para "Dados de MG". */
const pediuDados = (doc: Document): boolean => new URLSearchParams(doc.location?.search ?? '').get('painel') === 'dados';

@Component({
  selector: 'app-mapa',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    LegendaComponent,
    BarraComponent,
    BottomSheetComponent,
    PainelMgComponent,
    PainelMunicipioComponent,
    PainelPertoComponent,
    FichaComponent,
    ControlesMapaComponent,
    RuaComponent,
    EscolhaVersaoComponent,
  ],
  template: `
    <app-barra [ativo]="secao()" [noMapa]="true" (escolher)="irPara($event)" />
    <div class="area" [class.com-ficha]="fichaAberta()">
    <div class="canvas" #canvas role="application" aria-label="Mapa dos estabelecimentos de saúde do SUS em Minas Gerais"></div>

    @if (!emMunicipio() && !emPerto() && !fichaAberta() && !loc.escolhendo() && !rua.escolhendo()) {
      <details class="chave">
        <summary>
          <span class="faixa" aria-hidden="true">@for (cor of estado.temaDef().cores; track cor) { <i [style.background]="cor"></i> }</span>
          Legenda · {{ estado.temaDef().rotulo }}
        </summary>
        <app-legenda [titulo]="estado.temaDef().titulo" [unidade]="estado.temaDef().unidade" [itens]="itensLegenda()" />
      </details>
    }
    @if (noInicio() && cidades().length) {
      <section class="cidades" aria-labelledby="t-cidades">
        <h2 id="t-cidades">Cidades mais populosas</h2>
        @for (c of cidades(); track c.cd) {
          <button type="button" (click)="estado.selecionarMunicipio(c.cd)"><b>{{ c.nome }}</b>{{ numero(c.totalEstabelecimentos) }} unidades</button>
        }
      </section>
    }
    @if (pronto()) {
      @defer {
        <app-controles-mapa [girando]="girando()" (girar)="controller()?.girar($event)" />
      }
    }

    @if (!(tela.pequena() && fichaAberta())) {
      <app-bottom-sheet rotulo="de navegação" [(tamanho)]="tamanhoPainel">
        @if (emPerto()) {
          <app-painel-perto />
        } @else if (emMunicipio()) {
          <app-painel-municipio />
        } @else {
          <app-painel-mg [dados]="dados()" />
        }
      </app-bottom-sheet>
    }

    @if (fichaAberta()) {
      <app-bottom-sheet rotulo="do estabelecimento" lado="direita" [(tamanho)]="tamanhoFicha">
        <app-ficha />
      </app-bottom-sheet>
    }

    @if (rua.escolhendo()) {
      <div class="barra-escolha" role="region" aria-label="Escolher ponto para ver a rua">
        <span>Toque no mapa para ver a rua desse ponto.</span>
        <button type="button" class="btn sec" (click)="rua.escolhendo.set(false)">Cancelar</button>
      </div>
    } @else if (loc.escolhendo()) {
      <div class="barra-escolha" role="region" aria-label="Escolher ponto no mapa">
        @if (loc.pontoTocado()) {
          <span>Ponto marcado no mapa.</span>
          <button type="button" class="btn" (click)="estado.confirmarPontoTocado()">Usar este ponto</button>
        } @else {
          <span>Toque no mapa para escolher o ponto.</span>
        }
        <button type="button" class="btn sec" (click)="loc.cancelarEscolha()">Cancelar</button>
      </div>
    }

    <div class="carregando" aria-live="polite" role="status">
      @if (estado.carregandoGeral() || iniciando()) {
        <div class="overlay"><span class="giro" aria-hidden="true"></span> {{ motorAtivo === 'cesium' && iniciando() ? 'Abrindo o globo 3D…' : 'Carregando…' }}</div>
      }
    </div>

    @if (aviso(); as a) {
      <div class="aviso" role="status">
        <span>{{ a }}</span>
        <button type="button" class="fechar-aviso" (click)="aviso.set(null)" aria-label="Fechar aviso">×</button>
      </div>
    }

    @defer (when rua.alvo()) {
      <app-rua />
    }

    @if (mostrarEscolhaVersao()) {
      @defer {
        <app-escolha-versao />
      }
    }

    @if (estado.erroGeral() ?? erroMapa(); as msg) {
      <div class="faixa-erro" role="alert">
        <span>{{ msg }}</span>
        @if (estado.erroGeral()) {
          <button type="button" class="btn" (click)="estado.tentarNovamente()">Tentar novamente</button>
        }
      </div>
    }
    </div>
  `,
  styles: `
    :host { position: relative; display: block; width: 100%; height: 100dvh; overflow: hidden; }
    @media (min-width: 901px) and (max-width: 1100px) {
      .com-ficha app-bottom-sheet:first-of-type:not(:only-of-type) { display: none; }
    }
    .area { position: absolute; inset: 0; }
    .chave { position: absolute; z-index: 6; bottom: 12px; left: 404px; max-width: calc(100% - 490px); max-height: 65%; overflow: auto;
      border-radius: 14px; background: var(--hud); color: var(--hud-texto); --foco: var(--menta); box-shadow: 0 6px 22px rgba(6, 20, 34, 0.28); }
    .chave summary { display: flex; align-items: center; gap: 10px; min-height: 44px; padding: 0 14px; font-size: 0.875rem; font-weight: 600; cursor: pointer; }
    .chave summary:focus-visible { outline-offset: -3px; }
    .chave app-legenda { display: block; padding: 12px 14px; background: var(--superficie); color: var(--texto); }
    .faixa { display: flex; width: 64px; height: 10px; border-radius: 5px; overflow: hidden; }
    .faixa i { flex: 1; }
    .cidades { position: absolute; z-index: 4; left: 404px; right: 68px; bottom: 68px; display: flex; gap: 8px; }
    .cidades h2 { position: absolute; bottom: 100%; margin: 0 0 6px; padding: 2px 10px; border-radius: 8px; background: var(--hud); color: var(--hud-texto); font-size: 0.75rem; font-weight: 600; }
    .cidades button {
      flex: 1 1 0; min-width: 0; max-width: 170px; min-height: 56px; padding: 8px 12px; border: 0; border-radius: 14px; background: var(--superficie); color: var(--texto-suave);
      box-shadow: 0 6px 22px rgba(6, 20, 34, 0.2); font: inherit; font-size: 0.8125rem; text-align: left; cursor: pointer;
    }
    .cidades b { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--texto); font-size: 0.875rem; }
    .cidades button:hover { box-shadow: 0 0 0 2px var(--primaria); }
    @media (max-width: 1200px) { .cidades button:nth-of-type(n + 5) { display: none; } }
    @media (max-width: 900px), (max-height: 600px) { .cidades { display: none; } }
    @media (max-width: 900px) {
      .chave { left: 8px; top: var(--topo); bottom: auto; max-width: calc(100% - 76px); }
      .chave[open] { z-index: 8; max-height: calc(100% - var(--topo) - 8px); }
      .faixa { width: 40px; }
    }
    .canvas { position: absolute; inset: 0; }
    .overlay {
      position: absolute; z-index: 10; top: var(--topo); left: 50%; transform: translateX(-50%);
      display: flex; align-items: center; gap: 0.5rem; padding: 0.5rem 1rem;
      background: var(--superficie); color: var(--texto); border-radius: 24px; box-shadow: 0 2px 10px rgba(0,0,0,.3);
    }
    .giro { width: 16px; height: 16px; border: 3px solid var(--borda-forte); border-top-color: var(--primaria); border-radius: 50%; animation: gira 0.8s linear infinite; }
    @keyframes gira { to { transform: rotate(360deg); } }
    @media (prefers-reduced-motion: reduce) { .giro { animation-duration: 3s; } }
    .barra-escolha {
      position: absolute; z-index: 12; top: var(--topo); left: 50%; transform: translateX(-50%);
      display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 0.5rem;
      max-width: min(92vw, 560px); padding: 0.5rem 0.75rem; border-radius: 12px;
      background: var(--superficie); color: var(--texto); box-shadow: 0 2px 12px rgba(0,0,0,.35);
    }
    @media (max-width: 900px) { .barra-escolha { left: 12px; right: 64px; transform: none; max-width: none; } }
    .faixa-erro {
      position: absolute; z-index: 11; left: 50%; bottom: 16px; transform: translateX(-50%);
      max-width: min(92vw, 520px); display: flex; gap: 0.75rem; align-items: center;
      background: #7f1d1d; color: #fff; padding: 0.625rem 1rem; border-radius: 10px;
    }
    @media (max-width: 900px) { .faixa-erro { bottom: auto; top: var(--topo); } .overlay { top: calc(var(--topo) + 52px); } }
    .aviso {
      position: absolute; z-index: 11; left: 50%; top: calc(var(--topo) + 52px); transform: translateX(-50%); max-width: min(92vw, 520px);
      display: flex; gap: 0.5rem; align-items: center; padding: 0.5rem 0.5rem 0.5rem 1rem; border-radius: 10px;
      background: #263238; color: #fff; box-shadow: 0 2px 12px rgba(0,0,0,.35); font-size: 0.875rem;
    }
    .fechar-aviso { min-width: 32px; min-height: 32px; border: 0; background: none; color: inherit; font-size: 1.25rem; cursor: pointer; }
  `,
})
export class MapaComponent {
  protected readonly estado = inject(EstadoService);
  protected readonly itensLegenda = computed<ItemLegenda[]>(() => {
    const t = this.estado.temaDef();
    const classes = classesLegenda(this.estado.quebras(), t.cores, numeroCompacto).map((c) => ({
      ...c,
      contorno: true,
    }));
    return [...classes, { cor: '#d9d9d9', rotulo: 'Sem dado', contorno: true }];
  });

  protected readonly tela = inject(TelaService);
  protected readonly loc = this.estado.localizacao;
  protected readonly prefs = inject(PreferenciasMapaService);
  protected readonly rua = inject(RuaService);
  private readonly versao = inject(VersaoService);

  private readonly canvas = viewChild.required<ElementRef<HTMLElement>>('canvas');
  protected readonly controller = signal<ControladorMapa | null>(null);
  protected readonly pronto = signal(false);
  protected readonly girando = signal(false);
  protected readonly aviso = signal<string | null>(null);
  /** Só depois da hidratação (o SSR não sabe a versão escolhida no aparelho). */
  private readonly renderizado = signal(false);
  protected readonly mostrarEscolhaVersao = computed(
    () => this.renderizado() && this.versao.escolhendo(),
  );
  protected motorAtivo: Motor | null = null;
  private geracao = 0;
  private temporizadorAviso?: ReturnType<typeof setTimeout>;

  private readonly tokenIon = computed(() => this.estado.meta.dado()?.mapas?.cesiumIon ?? null);
  /** O ion só aceita o token nos domínios liberados no painel dele: null = ainda não testado. */
  private readonly ionAceito = signal<boolean | null>(null);
  private readonly querCesium = computed(() => this.prefs.modo() === '3d' && this.versao.completa());
  protected readonly iniciando = signal(false);
  protected readonly erroMapa = signal<string | null>(null);

  protected readonly tamanhoPainel = signal<TamanhoFolha>('meio');
  private readonly indicadores = signal(['macro', 'regiao'].includes(this.estado.rota().visao) || this.estado.rota().tipo !== null || pediuDados(inject(DOCUMENT)));

  protected readonly dados = computed(() => !this.emMunicipio() && !this.emPerto() && this.indicadores());

  protected readonly numero = numero;
  protected readonly secao = computed<ItemBarra | null>(() =>
    this.fichaAberta() || this.emMunicipio() ? null : this.emPerto() ? 'perto' : this.dados() ? 'dados' : 'buscar',
  );
  /** Tela inicial, sem nada escolhido: mostra atalhos para as maiores cidades. */
  protected readonly noInicio = computed(
    () => this.secao() === 'buscar' && !this.loc.escolhendo() && !this.rua.escolhendo() && !this.rua.alvo(),
  );
  protected readonly cidades = computed(() =>
    [...this.estado.listaMunicipios()].sort((a, b) => (b.populacao ?? 0) - (a.populacao ?? 0)).slice(0, 6),
  );

  protected irPara(item: ItemBarra): void {
    if (item !== 'perto') return this.abrir(item === 'dados');
    this.tamanhoPainel.set('meio');
    if (!this.emPerto()) this.estado.irParaPerto(null);
  }

  private abrir(dados: boolean): void {
    if (this.emMunicipio() || this.emPerto() || this.fichaAberta() || (!dados && this.dados())) {
      this.estado.limpar();
    }
    this.indicadores.set(dados);
    this.tamanhoPainel.set('meio');
  }

  protected readonly tamanhoFicha = signal<TamanhoFolha>('meio');

  protected readonly fichaAberta = computed(() => this.estado.rota().visao === 'estabelecimento');
  protected readonly emPerto = computed(() => this.estado.rota().visao === 'perto');
  protected readonly emMunicipio = computed(() => this.estado.cdMunicipio() !== null);
  private readonly coordenadasRota = computed(() =>
    this.estado.rota().visao === 'estabelecimento' ? (this.estado.rotaCalculada.dado()?.geometria.coordinates ?? null) : null,
  );
  private readonly chaveAlvo = computed(() => this.estado.alvo().chave);
  /** Ponto e raio de "perto": só eles reenquadram o mapa (filtros, critérios a pé e cor das ruas não). */
  private readonly circuloPerto = computed(
    () => {
      const r = this.estado.rota();
      return r.visao === 'perto' && r.ponto ? { ponto: r.ponto, raio: r.raio } : null;
    },
    { equal: (a, b) => JSON.stringify(a) === JSON.stringify(b) },
  );

  constructor() {
    const destroyRef = inject(DestroyRef);

    afterNextRender(() => this.renderizado.set(true));
    destroyRef.onDestroy(() => {
      this.geracao++;
      this.controller()?.destruir();
      clearTimeout(this.temporizadorAviso);
    });

    // O 3D completo (Cesium) depende do token do ion; sem ele, ou se for recusado, vale o 3D leve.
    effect(() => {
      if (!this.renderizado() || !this.querCesium() || this.ionAceito() !== null || this.estado.meta.carregando()) return;
      const token = this.tokenIon();
      untracked(() => void this.testarIon(token));
    });
    // Cria o mapa e troca de motor quando preciso. 2D e 3D leve são o mesmo mapa: só muda o relevo.
    effect(() => {
      if (!this.renderizado()) return;
      const quer = this.querCesium();
      const aceito = this.ionAceito();
      if (quer && aceito === null) return;
      untracked(() => void this.trocarMotor(quer && aceito ? 'cesium' : 'maplibre'));
    });

    const comMapa = () => (this.pronto() ? this.controller() : null);

    effect(() => {
      const c = comMapa();
      if (c) c.aplicarTema(this.estado.temaDef(), this.estado.quebras());
    });
    effect(() => {
      const c = comMapa();
      if (c) c.definirMunicipio(this.estado.cdMunicipio());
    });
    effect(() => {
      const c = comMapa();
      if (c) c.definirPontos(this.estado.pontosNoMapa());
    });
    effect(() => {
      const c = comMapa();
      if (c) c.definirPesquisaAtiva(this.estado.pesquisaAtiva() && !this.emMunicipio());
    });
    effect(() => {
      // Enquadra o resultado da pesquisa por tipo quando ele chega.
      const c = comMapa();
      const r = this.estado.pesquisaAtiva() ? this.estado.pesquisa.dado() : null;
      if (!c || !r?.features.length) return;
      untracked(() => c.enquadrarPontos(r.features.map((f) => f.geometry.coordinates), this.folgas(false), 12));
    });
    effect(() => {
      const c = comMapa();
      const r = this.estado.rota();
      if (c) c.definirSelecionado(r.visao === 'estabelecimento' ? r.cnes : null);
    });
    effect(() => {
      const c = comMapa();
      if (c) c.definirPertoAtivo(this.emPerto());
    });
    effect(() => {
      const c = comMapa();
      if (c) c.definirSetores(this.estado.rota().setores);
    });
    effect(() => {
      const c = comMapa();
      const pedido = this.estado.pedidoZoomSetores();
      if (c && pedido > 0) untracked(() => c.aproximarAte(ZOOM_MINIMO_SETORES, this.folgas(false)));
    });
    effect(() => {
      const c = comMapa();
      if (c) c.definirCamadasOsm(this.prefs.camadas());
    });
    effect(() => {
      const c = comMapa();
      const opcoes = this.prefs.modo() === '3d' ? this.prefs.opcoes3d() : null;
      if (c) c.definir3d(opcoes);
    });
    effect(() => {
      const c = comMapa();
      if (c) c.definirMarcadorRua(this.rua.alvo() ? this.rua.posicao() : null);
    });
    effect(() => {
      // Street View aberto: no celular o painel cobre a tela; no computador recolhe o painel de navegação.
      if (this.rua.alvo() && untracked(() => !this.tela.pequena())) this.tamanhoPainel.set('recolhido');
    });
    effect(() => {
      const c = comMapa();
      const escolhendo = this.loc.escolhendo() !== null || this.rua.escolhendo();
      if (c) c.definirEscolha(escolhendo);
      if (escolhendo && untracked(() => this.tela.pequena())) this.tamanhoPainel.set('recolhido');
    });
    effect(() => {
      const c = comMapa();
      if (c) c.definirToque(this.loc.pontoTocado());
    });
    effect(() => {
      const c = comMapa();
      const r = this.estado.rota();
      if (c) c.definirUsuario(r.visao === 'perto' ? r.ponto : r.visao === 'estabelecimento' ? r.de : null);
    });
    effect(() => {
      const c = comMapa();
      const r = this.estado.rota();
      if (c) c.definirCirculoRaio(r.visao === 'perto' ? r.ponto : null, r.raio);
    });
    effect(() => {
      const c = comMapa();
      const perto = this.emPerto() ? this.estado.pertoFiltrado() : [];
      if (c) c.definirPerto(perto);
    });
    effect(() => {
      const c = comMapa();
      if (c) c.definirCaminhada(this.emPerto() ? this.estado.trechosNoMapa() : null);
    });
    effect(() => {
      const c = comMapa();
      const circulo = this.circuloPerto();
      if (!c || !circulo) return;
      const bbox = bboxDoCirculo(circulo.ponto, circulo.raio * 1000);
      untracked(() => c.enquadrar(bbox, this.folgas(false)));
    });
    effect(() => {
      const c = comMapa();
      const coords = this.coordenadasRota();
      if (!c) return;
      c.definirRota(coords);
      if (coords) untracked(() => c.enquadrarPontos(coords, this.folgas(true), 17));
    });
    effect(() => {
      const c = comMapa();
      const chave = this.chaveAlvo();
      if (!c || chave === 'pendente' || chave === 'estabelecimento') return;
      untracked(() => c.enquadrar(this.estado.alvo().bbox, this.folgas(false)));
    });
    effect(() => {
      const c = comMapa();
      const f = this.estado.ficha.dado();
      // Com rota desenhada, quem enquadra é o efeito da rota (evita brigar por a câmera).
      if (c && f) untracked(() => this.coordenadasRota() ?? c.focar(f.lon, f.lat, this.folgas(true)));
    });
  }

  private acoes(geracao: number): AcoesMapa {
    const atual = () => geracao === this.geracao;
    return {
      verEstabelecimentos: (cd) => this.estado.selecionarMunicipio(cd),
      abrirEstabelecimento: (cnes) => this.estado.abrirEstabelecimento(cnes),
      pertoDeMim: () => void this.estado.pertoDeMim(),
      pontoTocado: (lat, lon) => {
        if (this.rua.escolhendo()) this.rua.abrir({ lat, lon, titulo: 'Ponto escolhido no mapa' });
        else this.loc.pontoTocado.set({ lat, lon });
      },
      zoomMudou: (z) => atual() && this.estado.zoomMapa.set(Math.round(z * 2) / 2),
      pronto: () => {
        if (!atual()) return;
        this.pronto.set(true);
        this.iniciando.set(false);
      },
    };
  }

  /** Pergunta ao Cesium ion se ele aceita o token neste domínio, antes de baixar os ~4 MB do Cesium. */
  private async testarIon(token: string | null): Promise<void> {
    const aceito =
      token !== null &&
      (await fetch(`https://api.cesium.com/v1/assets/1/endpoint?access_token=${encodeURIComponent(token)}`)
        .then((r) => r.ok)
        .catch(() => false));
    if (!aceito) this.avisar('O 3D completo não está disponível neste endereço. Mostrando o 3D leve.');
    this.ionAceito.set(aceito);
  }

  /** Destroi o mapa atual e cria o do motor pedido, na mesma vista. */
  private async trocarMotor(motor: Motor): Promise<void> {
    if (motor === this.motorAtivo) return;
    this.motorAtivo = motor;
    const geracao = ++this.geracao;
    const anterior = this.controller();
    const vista = anterior?.vista() ?? null;
    this.pronto.set(false);
    this.girando.set(false);
    this.controller.set(null);
    anterior?.destruir();
    const el = this.canvas().nativeElement;
    el.replaceChildren();
    el.className = 'canvas';
    this.iniciando.set(true);
    this.erroMapa.set(null);
    const eventos: EventosMapa = { aviso: (m) => this.avisar(m), giro: (g) => this.girando.set(g) };
    try {
      let c: ControladorMapa;
      if (motor === 'cesium') {
        const { Mapa3dController } = await import('../mapa3d/mapa3d-controller');
        c = await Mapa3dController.criar(
          el,
          this.acoes(geracao),
          eventos,
          { ionToken: this.tokenIon()!, opcoes: this.prefs.opcoes3d() },
          vista,
        );
      } else {
        c = await MapaController.criar(el, this.acoes(geracao), eventos, vista);
      }
      if (geracao !== this.geracao) {
        c.destruir();
        return;
      }
      this.controller.set(c);
    } catch {
      if (geracao !== this.geracao) return;
      this.iniciando.set(false);
      if (motor === 'cesium') {
        this.avisar('Não foi possível abrir o 3D completo neste aparelho. Mostrando o 3D leve.');
        this.ionAceito.set(false);
      } else {
        this.erroMapa.set('Não foi possível iniciar o mapa. Verifique se o seu navegador tem WebGL ativado e recarregue a página.');
      }
    }
  }

  private avisar(msg: string | null): void {
    this.aviso.set(msg);
    clearTimeout(this.temporizadorAviso);
    if (msg) this.temporizadorAviso = setTimeout(() => this.aviso.set(null), 9000);
  }

  /** Margens do enquadramento para não deixar o alvo atrás do painel. */
  private folgas(comFicha: boolean): Folgas {
    const base = 24;
    const topo = 76;
    if (this.tela.pequena()) {
      return { top: topo, right: base, left: base, bottom: Math.round(this.canvas().nativeElement.clientHeight * 0.45) + 10 };
    }
    const ficha = comFicha || this.fichaAberta();
    const largura = this.canvas().nativeElement.clientWidth;
    // Em tablets a ficha substitui a navegação para manter o mapa visível.
    const esquerda = ficha && largura <= 1100 ? base : 12 + 380 + base;
    return { top: topo, bottom: base, left: esquerda, right: (ficha ? 12 + 360 : 0) + 56 + base };
  }
}