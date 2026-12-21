import { classesLegenda } from '../../core/escala';
import { numeroCompacto } from '../../shared/formatadores';
import { LegendaComponent, type ItemLegenda } from '../../shared/legenda.component';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { EstadoService } from '../../core/estado.service';
import { PreferenciasMapaService, type ModoMapa } from '../../core/preferencias-mapa.service';
import { VersaoService } from '../../core/versao.service';
import { RuaComponent } from '../rua/rua.component';
import { RuaService } from '../rua/rua.service';
import type { AcoesMapa, Contexto3d, ControladorMapa } from './controlador';
import { ControlesMapaComponent } from './controles-mapa.component';
import { EscolhaVersaoComponent } from './escolha-versao.component';
import { ZOOM_MINIMO_SETORES } from '../../core/setores';
import { bboxDoCirculo } from '../../core/geojson';
import { BottomSheetComponent, type TamanhoFolha } from '../../shared/bottom-sheet.component';
import { TelaService } from '../../shared/tela.service';
import { FichaComponent } from '../estabelecimento/ficha.component';
import { PainelMunicipioComponent } from '../municipio/painel-municipio.component';
import { PainelPertoComponent } from '../perto/painel-perto.component';
import { MapaController, type Folgas } from './mapa-controller';
import { PainelMgComponent } from './painel-mg.component';

@Component({
  selector: 'app-mapa',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    LegendaComponent,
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
    <nav aria-label="Serviços">
      <strong><svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true">
        <rect width="32" height="32" rx="10" fill="#1351b4"/>
        <path d="M16 26Q5 16 8 10C11 4 21 4 24 10Q27 16 16 26" fill="white"/>
        <path d="M16 9v10M11 14h10" stroke="#00796b" stroke-width="3"/>
      </svg>WebGIS SUS · MG</strong>
      <button [attr.aria-pressed]="!dados() && !emPerto()" (click)="abrir(false)">Buscar unidade</button>
      <button [attr.aria-pressed]="emPerto()" (click)="tamanhoPainel.set('cheio'); !emPerto() && estado.irParaPerto(null)">Perto de mim</button>
      <button [attr.aria-pressed]="dados() && !emPerto()" (click)="abrir(true)">Dados de MG</button>
      <a href="/sobre">Sobre o projeto</a>
    </nav>
    <div class="area" [class.com-ficha]="fichaAberta()">
    <div class="canvas" #canvas role="application" aria-label="Mapa dos estabelecimentos de saúde do SUS em Minas Gerais"></div>

    @if (!emMunicipio() && !emPerto() && !fichaAberta() && !loc.escolhendo() && !rua.escolhendo()) {
      <details class="chave">
        <summary>Legenda · {{ estado.temaDef().rotulo }}</summary>
        <app-legenda [titulo]="estado.temaDef().titulo" [unidade]="estado.temaDef().unidade" [itens]="itensLegenda()" />
      </details>
    }
    @if (pronto()) {
      @defer {
        <app-controles-mapa [style.top.px]="prefs.modo() === '3d' ? 164 : 132" [girando]="girando()" (girar)="controller()?.girar?.($event)" />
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
        <div class="overlay"><span class="giro" aria-hidden="true"></span> {{ iniciando() && prefs.modo() === '3d' ? 'Abrindo o globo 3D…' : 'Carregando…' }}</div>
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
    :host { position: relative; display: flex; flex-direction: column; width: 100%; height: 100dvh; overflow: hidden; }
    @media (min-width: 901px) and (max-width: 1100px) {
      .com-ficha app-bottom-sheet:first-of-type:not(:only-of-type) { display: none; }
    }
    .area { position: relative; flex: 1; min-height: 0; }
    nav, strong { display: flex; align-items: center; }
    nav { background: white; padding: 0 24px; gap: 8px; box-shadow: 0 1px 8px #102d5726; z-index: 8; }
    strong { gap: 10px; color: #0c326f; margin-right: 4vw; }
    nav a { margin-left: auto; color: var(--primaria); font-size: .9rem; }
    nav button { font: inherit; font-weight: 600; color: #41536d; border: none; background: white; min-height: 64px; padding: 0 18px; cursor: pointer; }
    nav button:hover { background: var(--destaque); }
    nav button[aria-pressed=true] { color: var(--primaria); box-shadow: inset 0 -4px var(--primaria); background: #f2f7ff; }
    @media(max-width: 1050px) {
      nav { padding: 0; gap: 0; }
      nav strong, nav a { display: none; }
      nav button { flex: 1; min-width: 0; overflow-wrap: anywhere; min-height: 52px; padding: 4px; font-size: .875rem; }
    }
    .chave { position: absolute; z-index: 8; bottom: 42px; left: 406px; max-width: calc(100% - 490px);
      max-height: 65%; overflow: auto; border-radius: 14px; background: white; box-shadow: 0 3px 14px #102d5733; }
    .chave summary { cursor: pointer; padding: 12px 14px; font-size: .875rem; font-weight: 600; color: #0c326f; min-height: 44px; }
    .chave app-legenda { display: block; padding: 0 14px 14px; }
    @media (max-width: 900px) {
      .chave { left: 8px; top: 6px; bottom: auto; max-width: calc(100% - 162px); }
      .chave summary { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; padding: 12px 10px; }
      .chave[open] { z-index: 9; max-width: calc(100% - 16px); max-height: calc(100% - 12px); }
      .chave[open] summary { white-space: normal; }
    }
    @media (max-height: 500px) {
      nav button { min-height: 44px; }
      .chave { bottom: auto; top: 6px; }
    }
    .canvas { position: absolute; inset: 0; }
    .overlay {
      position: absolute; z-index: 10; top: 12px; left: 50%; transform: translateX(-50%);
      display: flex; align-items: center; gap: 0.5rem; padding: 0.5rem 1rem;
      background: var(--superficie); color: var(--texto); border-radius: 24px; box-shadow: 0 2px 10px rgba(0,0,0,.3);
    }
    .giro { width: 16px; height: 16px; border: 3px solid var(--borda-forte); border-top-color: var(--primaria); border-radius: 50%; animation: gira 0.8s linear infinite; }
    @keyframes gira { to { transform: rotate(360deg); } }
    @media (prefers-reduced-motion: reduce) { .giro { animation-duration: 3s; } }
    .barra-escolha {
      position: absolute; z-index: 12; top: 12px; left: 50%; transform: translateX(-50%);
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
    @media (max-width: 900px) { .faixa-erro { bottom: auto; top: 12px; } .overlay { top: 60px; } }
    .aviso {
      position: absolute; z-index: 11; left: 50%; top: 60px; transform: translateX(-50%); max-width: min(92vw, 520px);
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
  private modoAtivo: ModoMapa | null = null;
  private geracao = 0;
  private temporizadorAviso?: ReturnType<typeof setTimeout>;

  private readonly contexto3d = computed<Contexto3d>(() => ({
    versao: this.versao.versao() ?? 'gratuita',
    ionToken: this.estado.meta.dado()?.mapas?.cesiumIon ?? null,
    opcoes: this.prefs.opcoes3d(),
  }));
  protected readonly iniciando = signal(false);
  protected readonly erroMapa = signal<string | null>(null);

  protected readonly tamanhoPainel = signal<TamanhoFolha>('meio');
  private readonly indicadores = signal(['macro', 'regiao'].includes(this.estado.rota().visao) || this.estado.rota().tipo !== null);

  protected readonly dados = computed(() => !this.emMunicipio() && !this.emPerto() && this.indicadores());

  protected abrir(dados: boolean): void {
    if (this.emMunicipio() || this.emPerto() || this.fichaAberta() || (!dados && this.dados())) {
      this.estado.limpar();
    }
    this.indicadores.set(dados);
    this.tamanhoPainel.set('cheio');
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

    // Cria o mapa (2D ou 3D) e troca quando o modo muda; o 3D espera os tokens de /api/meta.
    effect(() => {
      if (!this.renderizado()) return;
      const modo = this.prefs.modo();
      if (modo === '3d' && this.estado.meta.carregando()) return;
      untracked(() => void this.trocarMotor(modo));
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
      const ctx = this.contexto3d();
      if (c?.definirOpcoes3d) c.definirOpcoes3d(ctx);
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

  /** Destroi o mapa atual e cria o do modo pedido, na mesma vista. */
  private async trocarMotor(modo: ModoMapa): Promise<void> {
    if (modo === this.modoAtivo) return;
    this.modoAtivo = modo;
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
    try {
      let c: ControladorMapa;
      if (modo === '3d') {
        const { Mapa3dController } = await import('../mapa3d/mapa3d-controller');
        c = await Mapa3dController.criar(
          el,
          this.acoes(geracao),
          { aviso: (m) => this.avisar(m), giro: (g) => this.girando.set(g) },
          this.contexto3d(),
          vista,
        );
      } else {
        c = await MapaController.criar(el, this.acoes(geracao), vista);
      }
      if (geracao !== this.geracao) {
        c.destruir();
        return;
      }
      this.controller.set(c);
    } catch {
      if (geracao !== this.geracao) return;
      this.iniciando.set(false);
      if (modo === '3d') {
        this.avisar('Não foi possível abrir o globo 3D neste aparelho. Voltamos ao mapa 2D.');
        this.modoAtivo = null;
        this.prefs.modo.set('2d');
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
    if (this.tela.pequena()) {
      return { top: base, right: base, left: base, bottom: Math.round(this.canvas().nativeElement.clientHeight * 0.45) + 10 };
    }
    const ficha = comFicha || this.fichaAberta();
    const largura = this.canvas().nativeElement.clientWidth;
    // Em tablets a ficha substitui a navegação para manter o mapa visível.
    const esquerda = ficha && largura <= 1100 ? base : 12 + 380 + base;
    return { top: base, bottom: base, left: esquerda, right: ficha ? 12 + 360 + base : base };
  }
}