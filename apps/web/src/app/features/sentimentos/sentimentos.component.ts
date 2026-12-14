import { DOCUMENT } from '@angular/common';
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
  viewChild,
} from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import {
  contarEmocoes,
  escreverFiltro,
  FONTES_SENTIMENTO,
  lerFiltro,
  MIN_POSTS_COROPLETICO,
  DIAS_COROPLETICO,
  RAIOS_KM,
  RETENCAO_DIAS,
  ROTULO_FONTE,
  ROTULO_POSICAO,
  separarTermos,
  postsParaCsv,
  type ClasseSentimento,
  type ColetaSentimentoDTO,
  type ContextoCompartilhamento,
  type FiltroSentimentos,
  type FonteSentimento,
  type LugarDTO,
  type PostSentimentoDTO,
} from '@webgissus/domain';
import { ApiService } from '../../core/api.service';
import { municipiosQueCasam } from '../../core/busca-municipio';
import { carregar } from '../../core/carregar';
import { bboxDoCirculo } from '../../core/geojson';
import { CompartilharComponent } from '../../shared/compartilhar.component';
import { numero } from '../../shared/formatadores';
import { EmocoesComponent } from './emocoes.component';
import { GraficoSerieComponent } from './grafico-serie.component';
import { COR_CLASSE, CORES_MEDIA, ROTULOS_MEDIA, SentimentosMapa } from './sentimentos-mapa';

const ROTULO_CLASSE: Record<ClasseSentimento, string> = { positivo: 'Positivo', neutro: 'Neutro', negativo: 'Negativo' };
/** Símbolo junto da cor: a classe nunca depende só dela. */
const SIMBOLO_CLASSE: Record<ClasseSentimento, string> = { positivo: '▲', neutro: '●', negativo: '▼' };
const LOTE_LISTA = 30;
const ATRASO_BUSCA_MS = 400;

/** Mapa de sentimentos (ADR 0012): o que se diz nas redes sociais sobre a saúde pública em MG. */
@Component({
  selector: 'app-sentimentos',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, GraficoSerieComponent, EmocoesComponent, CompartilharComponent],
  template: `
    <header class="topo">
      <a class="marca" routerLink="/">WebGIS SUS-MG</a>
      <nav aria-label="Páginas do site">
        <a routerLink="/">Mapa</a>
        <a routerLink="/sentimentos" aria-current="page" class="atual">Sentimentos</a>
        <a routerLink="/sobre">Sobre</a>
        <a routerLink="/privacidade">Privacidade</a>
      </nav>
    </header>

    <div class="corpo">
      <main id="principal" tabindex="-1" class="painel">
        <h1>Atendimento na rede pública</h1>
        <p class="muted intro">
          Relatos sobre atendimento, espera, acesso e condições dos serviços de saúde em Minas Gerais nos últimos {{ retencao }} dias.
        </p>

        <section aria-labelledby="t-filtros" class="bloco">
          <h2 id="t-filtros" class="sr">Filtros</h2>
          <div class="ctrl">
            <label for="busca-sent">Município, bairro ou endereço</label>
            <input
              id="busca-sent"
              type="search"
              autocomplete="off"
              enterkeyhint="search"
              placeholder="Ex.: Uberlândia, Savassi"
              [value]="textoBusca()"
              (input)="digitar($any($event.target).value)"
            />
          </div>
          <div aria-live="polite" class="muted pequeno">
            @if (lugares.carregando()) {
              Buscando bairros e endereços…
            } @else if (lugares.erro()) {
              <span class="erro">A busca de endereços está indisponível agora.</span>
            }
          </div>
          @if (achadosMunicipio().length || achadosLugar().length) {
            <ul class="lista" aria-label="Lugares encontrados">
              @for (m of achadosMunicipio(); track m.cd) {
                <li><button type="button" (click)="escolherMunicipio(m.cd)"><span class="nome">{{ m.nome }}</span><span class="muted">Município</span></button></li>
              }
              @for (l of achadosLugar(); track $index) {
                <li><button type="button" (click)="escolherLugar(l)"><span class="nome">{{ l.nome }}</span><span class="muted">{{ l.descricao }}</span></button></li>
              }
            </ul>
          }

          @if (rotuloLugar(); as lugar) {
            <div class="selecao">
              <span>Mostrando: <b>{{ lugar }}</b></span>
              <button type="button" class="btn sec mini" (click)="limparLugar()">Todo o estado</button>
            </div>
          }
          @if (filtro().lat !== undefined) {
            <div class="ctrl">
              <label for="raio-sent">Raio em volta do ponto</label>
              <select id="raio-sent" [value]="filtro().raio" (change)="mudarRaio($any($event.target).value)">
                @for (r of raios; track r) {
                  <option [value]="r" [selected]="r === filtro().raio">{{ r }} km</option>
                }
              </select>
            </div>
          }

          <form class="ctrl" (submit)="$event.preventDefault(); aplicarTermos(termosInput.value)">
            <label for="termos-sent">Palavras no texto (separe por vírgula)</label>
            <div class="linha">
              <input #termosInput id="termos-sent" type="text" placeholder="Ex.: UPA, vacina, fila" [value]="filtro().termos.join(', ')" />
              <button type="submit" class="btn">Filtrar</button>
            </div>
          </form>

          <fieldset class="redes">
            <legend>Redes</legend>
            @for (r of fontes; track r) {
              <label class="check">
                <input
                  type="checkbox"
                  [checked]="filtro().redes.includes(r)"
                  [disabled]="filtro().redes.length === 1 && filtro().redes.includes(r)"
                  (change)="alternarRede(r, $any($event.target).checked)"
                />
                {{ rotuloFonte[r] }}
              </label>
            }
          </fieldset>

          <div class="ctrl">
            <label for="dias-sent">Período</label>
            <select id="dias-sent" (change)="mudarDias($any($event.target).value)">
              @for (d of opcoesDias; track d) {
                <option [value]="d" [selected]="d === filtro().dias">{{ d === 1 ? 'Último dia' : 'Últimos ' + d + ' dias' }}</option>
              }
            </select>
          </div>
        </section>

        <section aria-labelledby="t-resumo" class="bloco">
          <h2 id="t-resumo">Resumo</h2>
          @if (serie.erro() || posts.erro()) {
            <p class="erro">{{ serie.erro() ?? posts.erro() }}</p>
          } @else if (serie.carregando() && !serie.dado()) {
            <p class="muted">Carregando…</p>
          } @else if (serie.dado() && totais().total === 0) {
            <p role="status">Nenhum relato sobre o atendimento com esses filtros. A falta de relatos não indica satisfação nem insatisfação.</p>
          } @else {
            <p class="total"><b>{{ numero(totais().total) }}</b> {{ totais().total === 1 ? 'post encontrado' : 'posts encontrados' }}</p>
            <ul class="classes">
              @for (c of classes; track c) {
                <li>
                  <span class="simbolo" [style.color]="cor[c]" aria-hidden="true">{{ simbolo[c] }}</span>
                  {{ rotuloClasse[c] }} <b>{{ numero(totais()[c]) }}</b>
                  @if (totais().total) { <span class="muted">({{ pct(totais()[c]) }})</span> }
                </li>
              }
            </ul>
            @if (serie.dado(); as s) {
              <h3>Posts por dia</h3>
              <app-grafico-serie [serie]="s" />
            }
            <h3>Emoções</h3>
            <app-emocoes [contagem]="emocoes()" />
          }
        </section>

        <section aria-labelledby="t-posts" class="bloco">
          <h2 id="t-posts">Posts</h2>
          @if (selecionados()) {
            <div class="selecao">
              <span>{{ listaVisivel().length }} {{ listaVisivel().length === 1 ? 'post' : 'posts' }} no ponto escolhido no mapa</span>
              <button type="button" class="btn sec mini" (click)="selecionados.set(null)">Ver todos</button>
            </div>
          } @else if ((posts.dado()?.total ?? 0) > (posts.dado()?.posts?.length ?? 0)) {
            <p class="muted pequeno">Mostrando os {{ posts.dado()!.posts.length }} mais recentes de {{ numero(posts.dado()!.total) }}.</p>
          }
          @if (posts.dado()?.posts?.length === 0) {
            <p class="muted">A coleta é diária. Novos relatos podem aparecer na próxima atualização.</p>
          }
          <ul class="posts">
            @for (p of listaVisivel(); track p.url) {
              <li>
                <div class="meta">
                  <span class="classe" [style.--cor]="cor[p.classe]"><span aria-hidden="true">{{ simbolo[p.classe] }}</span> {{ rotuloClasse[p.classe] }}</span>
                  <span>{{ rotuloFonte[p.rede] }}</span>
                  <span class="muted">{{ dataHora(p.criadoEm) }}</span>
                </div>
                <p class="texto">{{ p.texto }}</p>
                <div class="meta muted">
                  <span>{{ p.nomeUnidade ? p.nomeUnidade + ' · ' : '' }}{{ p.nomeMunicipio }}</span>
                  <span>{{ rotuloPosicao[p.tipoPosicao] }}</span>
                  <a [href]="p.url" target="_blank" rel="noopener noreferrer">Ver na rede<span class="sr"> (abre em nova aba)</span></a>
                </div>
              </li>
            }
          </ul>
          @if (!selecionados() && listaFiltrada().length > listaVisivel().length) {
            <button type="button" class="btn sec largo" (click)="mostrar.update((n) => n + lote)">Mostrar mais</button>
          }
        </section>

        <section class="bloco acoes" aria-label="Baixar e compartilhar">
          <button type="button" class="btn sec" [disabled]="!posts.dado()?.posts?.length" (click)="baixarCsv()">Baixar CSV</button>
          <app-compartilhar [contexto]="contexto()" />
        </section>

        <section aria-labelledby="t-sobre" class="bloco nota">
          <h2 id="t-sobre">Como ler este mapa</h2>
          <p>
            O filtro procura frases sobre o serviço. Uma notícia que apenas menciona o resgate pelo SAMU, por exemplo,
            fica de fora. A análise usa os trechos selecionados e a lista mostra a publicação original.
          </p>
          <p>
            A classificação é automática, feita por dicionários de palavras (VADER e LeIA para o sentimento, NRC EmoLex
            para as emoções). Ela <b>erra com ironia, sarcasmo, gírias e erros de digitação</b>: use como termômetro do
            que se fala, não como avaliação de uma unidade.
          </p>
          <p>
            Os pontos mostram cada post. Quem marca a posição exata aparece no lugar; quem cita uma unidade aparece nela;
            quem cita só o município aparece num ponto dentro dele. As cores dos municípios são a média dos últimos
            {{ diasCoropletico }} dias, só onde há pelo menos {{ minPosts }} posts.
          </p>
          <ul class="legenda-media" aria-label="Legenda dos municípios">
            @for (c of coresMedia; track c; let i = $index) {
              <li><span class="sw quadrado" [style.background]="c"></span>{{ rotulosMedia[i] }}</li>
            }
          </ul>
          <p>
            O texto dos posts fica guardado por {{ retencao }} dias; depois, só contagens por dia e município. Veja a
            <a routerLink="/privacidade">página de privacidade</a>.
          </p>
          <p class="pequeno muted">{{ situacaoColetas() }}</p>
          <p class="pequeno muted" lang="en">
            This application makes use of the NRC Emotion Lexicon, created by Saif M. Mohammad and Peter D. Turney at
            the National Research Council Canada.
            <a href="https://saifmohammad.com/WebPages/NRC-Emotion-Lexicon.htm" target="_blank" rel="noopener">NRC Emotion Lexicon</a>
          </p>
        </section>
      </main>

      @if (falhaMapa()) {
        <p class="aviso-mapa" role="alert">Não foi possível abrir o mapa. Você ainda pode usar os filtros e a lista de publicações. Para tentar de novo, recarregue a página.</p>
      }
      <div class="mapa" [hidden]="falhaMapa()" #mapa role="region" aria-label="Mapa dos posts e da média por município"></div>
    </div>
  `,
  styles: `
    :host { display: flex; flex-direction: column; height: 100dvh; background: #f6f8fb; }
    .topo { background: var(--primaria); color: #fff; display: flex; align-items: center; justify-content: space-between; gap: 0.5rem 1rem; flex-wrap: wrap; padding: 0 1rem; }
    .marca { color: #fff; font-weight: 800; font-size: 1.125rem; text-decoration: none; min-height: 48px; display: inline-flex; align-items: center; }
    nav { display: flex; gap: 0.25rem; flex-wrap: wrap; }
    nav a { color: #fff; text-decoration: none; min-height: 44px; display: inline-flex; align-items: center; padding: 0 0.75rem; border-radius: 8px; font-weight: 600; font-size: 0.9375rem; }
    nav a:hover, nav a.atual { background: rgba(255, 255, 255, 0.18); }
    nav a.atual { text-decoration: underline; text-underline-offset: 4px; }
    .corpo { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(340px, 420px) 1fr; }
    .painel { overflow-y: auto; padding: 1rem; background: var(--superficie); border-right: 1px solid var(--borda); outline: none; }
    .mapa[hidden] { display: none; }
    .aviso-mapa { padding: 1rem; margin: 0; }
    .mapa { min-height: 0; }
    h1 { font-size: 1.375rem; margin: 0 0 0.25rem; }
    h2 { font-size: 1.0625rem; margin: 0 0 0.5rem; }
    h3 { font-size: 0.9375rem; margin: 1rem 0 0.375rem; }
    .intro { margin: 0 0 0.5rem; font-size: 0.9375rem; }
    .bloco { padding: 0.75rem 0; border-top: 1px solid var(--borda); }
    .pequeno { font-size: 0.8125rem; }
    .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
    .linha { display: flex; gap: 0.5rem; }
    .linha input { flex: 1; min-width: 0; }
    .selecao { display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; margin: 0.5rem 0; padding: 0.375rem 0.5rem; background: var(--destaque); border-radius: 8px; font-size: 0.875rem; }
    .btn.mini { min-height: 36px; padding: 0 0.625rem; font-size: 0.8125rem; }
    .btn.largo { width: 100%; margin-top: 0.5rem; }
    .redes { border: 0; margin: 0.5rem 0; padding: 0; display: flex; flex-wrap: wrap; gap: 0 1rem; }
    .redes legend { font-size: 0.8125rem; font-weight: 600; color: var(--texto-suave); padding: 0; }
    .check { display: inline-flex; align-items: center; gap: 0.375rem; min-height: 44px; }
    .check input { width: 20px; height: 20px; }
    .total { margin: 0 0 0.25rem; font-size: 1.0625rem; }
    .classes { list-style: none; margin: 0; padding: 0; display: flex; gap: 0.25rem 1rem; flex-wrap: wrap; font-size: 0.9375rem; }
    .simbolo { font-size: 0.875em; }
    .posts { list-style: none; margin: 0; padding: 0; }
    .posts li { padding: 0.625rem 0; border-bottom: 1px solid var(--borda); }
    .meta { display: flex; flex-wrap: wrap; gap: 0.125rem 0.75rem; font-size: 0.8125rem; align-items: center; }
    .meta a { color: #0d47a1; }
    .classe { font-weight: 700; color: var(--texto); border-left: 4px solid var(--cor); padding-left: 0.375rem; }
    .classe span { color: var(--cor); }
    .texto { margin: 0.25rem 0; white-space: pre-line; overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 6; -webkit-box-orient: vertical; overflow: hidden; }
    .acoes { display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: flex-start; }
    .nota p { font-size: 0.875rem; line-height: 1.5; margin: 0 0 0.5rem; }
    .nota a { color: #0d47a1; }
    .legenda-media { list-style: none; margin: 0 0 0.5rem; padding: 0; display: flex; flex-wrap: wrap; gap: 0.25rem 0.75rem; font-size: 0.8125rem; }
    .legenda-media li { display: inline-flex; align-items: center; gap: 0.375rem; }
    .sw.quadrado { border-radius: 3px; }
    @media (max-width: 760px) {
      :host { height: auto; min-height: 100dvh; }
      .corpo { display: flex; flex-direction: column-reverse; }
      .mapa { height: 38dvh; position: sticky; top: 0; z-index: 1; }
      .painel { overflow-wrap: anywhere; }
      .topo { gap: 0; padding: 0 10px; }
      nav a { padding: 0 6px; font-size: .875rem; }
      .painel { overflow: visible; border-right: 0; }
    }
  `,
})
export class SentimentosComponent {
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly doc = inject(DOCUMENT);
  protected readonly falhaMapa = signal(false);
  private readonly elMapa = viewChild.required<ElementRef<HTMLElement>>('mapa');
  /** Só existe no navegador, depois do primeiro render. */
  private readonly mapaSig = signal<SentimentosMapa | null>(null);
  private get mapa(): SentimentosMapa | null {
    return this.mapaSig();
  }

  protected readonly fontes = FONTES_SENTIMENTO;
  protected readonly rotuloFonte = ROTULO_FONTE;
  protected readonly rotuloPosicao = ROTULO_POSICAO;
  protected readonly rotuloClasse = ROTULO_CLASSE;
  protected readonly simbolo = SIMBOLO_CLASSE;
  protected readonly cor = COR_CLASSE;
  protected readonly classes: readonly ClasseSentimento[] = ['positivo', 'neutro', 'negativo'];
  protected readonly raios = RAIOS_KM;
  protected readonly opcoesDias = Array.from({ length: RETENCAO_DIAS }, (_, i) => RETENCAO_DIAS - i);
  protected readonly retencao = RETENCAO_DIAS;
  protected readonly diasCoropletico = DIAS_COROPLETICO;
  protected readonly minPosts = MIN_POSTS_COROPLETICO;
  protected readonly coresMedia = CORES_MEDIA;
  protected readonly rotulosMedia = ROTULOS_MEDIA;
  protected readonly lote = LOTE_LISTA;
  protected readonly numero = numero;

  protected readonly filtro = signal<FiltroSentimentos>(
    lerFiltro(new URLSearchParams(this.route.snapshot.queryParams as Record<string, string>)),
  );

  private readonly listaMunicipios = carregar(signal(true), () => this.api.municipios());
  protected readonly posts = carregar(this.filtro, (f) => this.api.sentimentosPosts(f));
  protected readonly serie = carregar(this.filtro, (f) => this.api.sentimentosSerie(f));
  private readonly coropletico = carregar(
    computed(() => this.filtro().redes.join(',')),
    (redes) => this.api.sentimentosMunicipios(redes.split(',') as FonteSentimento[]),
  );
  private readonly coletas = carregar(signal(true), () => this.api.sentimentosColetas());

  /** Posts escolhidos clicando num ponto do mapa (índices na lista carregada). */
  protected readonly selecionados = signal<number[] | null>(null);
  protected readonly mostrar = signal(LOTE_LISTA);

  protected readonly listaFiltrada = computed<PostSentimentoDTO[]>(() => {
    const lista = this.posts.dado()?.posts ?? [];
    const sel = this.selecionados();
    return sel ? sel.map((i) => lista[i]).filter(Boolean) : lista;
  });
  protected readonly listaVisivel = computed(() =>
    this.selecionados() ? this.listaFiltrada() : this.listaFiltrada().slice(0, this.mostrar()),
  );

  /** Totais pela série (conta todos os posts, não só os 500 da lista). */
  protected readonly totais = computed(() => {
    const t = { total: 0, positivo: 0, neutro: 0, negativo: 0 };
    for (const d of this.serie.dado() ?? []) {
      t.total += d.total;
      t.positivo += d.positivo;
      t.neutro += d.neutro;
      t.negativo += d.negativo;
    }
    return t;
  });
  protected readonly emocoes = computed(() => contarEmocoes(this.posts.dado()?.posts ?? []));

  private readonly nomes = computed(() => new Map((this.listaMunicipios.dado() ?? []).map((m) => [m.cd, m.nome])));
  /** Nome do lugar escolhido pela busca (o endereço só existe nesta visita; vindo de link, "ponto escolhido"). */
  private readonly nomeLugar = signal<string | null>(null);
  protected readonly rotuloLugar = computed(() => {
    const f = this.filtro();
    if (f.e) return this.nomes().get(f.e) ?? 'Município escolhido';
    if (f.lat !== undefined) return `${f.raio} km em volta de ${this.nomeLugar() ?? 'ponto escolhido'}`;
    return null;
  });
  protected readonly contexto = computed<ContextoCompartilhamento>(() => {
    const f = this.filtro();
    const nome = f.e ? this.nomes().get(f.e) : undefined;
    if (nome) return { tipo: 'sentimentos', lugar: `${nome} (MG)` };
    if (f.lat !== undefined && this.nomeLugar()) return { tipo: 'sentimentos', lugar: `${this.nomeLugar()} (MG)` };
    return { tipo: 'sentimentos' };
  });

  protected readonly situacaoColetas = computed(() => {
    const c = this.coletas.dado();
    if (!c) return '';
    return `Coleta diária. ${c.map((x) => `${ROTULO_FONTE[x.rede]}: ${situacao(x)}`).join(' · ')}.`;
  });

  // Busca de lugar
  protected readonly textoBusca = signal('');
  private readonly termoBusca = signal('');
  private temporizador: ReturnType<typeof setTimeout> | undefined;
  protected readonly lugares = carregar(
    computed(() => (this.termoBusca().length >= 3 ? this.termoBusca() : null)),
    (q) => this.api.lugares(q, 5),
  );
  protected readonly achadosMunicipio = computed(() => {
    const t = this.textoBusca().trim();
    return t.length >= 2 ? municipiosQueCasam(this.listaMunicipios.dado() ?? [], t) : [];
  });
  protected readonly achadosLugar = computed(() =>
    this.textoBusca().trim().length >= 3 ? (this.lugares.dado() ?? []).filter((l) => l.tipo !== 'cidade') : [],
  );

  constructor() {
    // URL ⇄ filtro: o link copiado reproduz a consulta (sem histórico a cada mudança).
    effect(() => {
      const q = escreverFiltro(this.filtro()).toString();
      const atual = this.router.url.split('?')[1] ?? '';
      if (q === atual) return;
      void this.router.navigate([], {
        relativeTo: this.route,
        queryParams: Object.fromEntries(new URLSearchParams(q)),
        replaceUrl: true,
      });
    });
    // Dados → mapa.
    effect(() => this.mapaSig()?.definirPosts(this.posts.dado()?.posts ?? []));
    effect(() => this.mapaSig()?.definirCoropletico(this.coropletico.dado() ?? []));
    effect(() => {
      const mapa = this.mapaSig();
      const f = this.filtro();
      mapa?.destacarMunicipio(f.e ?? null);
      mapa?.definirCirculo(f.lat !== undefined && f.lon !== undefined ? { lat: f.lat, lon: f.lon, raioM: (f.raio ?? 10) * 1000 } : null);
    });
    effect(() => {
      this.posts.dado();
      this.selecionados.set(null);
      this.mostrar.set(LOTE_LISTA);
    });

    const destroyRef = inject(DestroyRef);
    afterNextRender(async () => {
      let mapa: SentimentosMapa;
      try {
        mapa = await SentimentosMapa.criar(this.elMapa().nativeElement, {
          municipio: (cd) => this.escolherMunicipio(cd, false),
          posts: (indices) => {
            this.selecionados.set(indices);
            this.doc.getElementById('t-posts')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          },
        });
      } catch {
        if (!destroyRef.destroyed) this.falhaMapa.set(true);
        return;
      }
      // A navegação pode ter destruído a tela enquanto os módulos carregavam.
      if (destroyRef.destroyed) {
        mapa.destruir();
        return;
      }
      this.mapaSig.set(mapa);
      const f = this.filtro();
      if (f.e) this.enquadrarMunicipio(f.e);
      else if (f.lat !== undefined && f.lon !== undefined) mapa.enquadrar(bboxDoCirculo({ lat: f.lat, lon: f.lon }, (f.raio ?? 10) * 1000));
    });
    destroyRef.onDestroy(() => {
      clearTimeout(this.temporizador);
      this.mapa?.destruir();
    });
  }

  protected digitar(valor: string): void {
    this.textoBusca.set(valor);
    clearTimeout(this.temporizador);
    this.temporizador = setTimeout(() => this.termoBusca.set(valor.trim()), ATRASO_BUSCA_MS);
  }

  private limparBusca(): void {
    clearTimeout(this.temporizador);
    this.textoBusca.set('');
    this.termoBusca.set('');
  }

  protected escolherMunicipio(cd: string, limpar = true): void {
    if (limpar) this.limparBusca();
    this.nomeLugar.set(null);
    this.filtro.update((f) => ({ ...f, e: cd, lat: undefined, lon: undefined, raio: undefined }));
    this.enquadrarMunicipio(cd);
  }

  private enquadrarMunicipio(cd: string): void {
    if (!this.mapa) return;
    this.api.municipio(cd).subscribe({ next: (m) => this.mapa?.enquadrar(m.bbox), error: () => undefined });
  }

  protected escolherLugar(l: LugarDTO): void {
    this.limparBusca();
    this.nomeLugar.set(l.nome);
    const raio = this.filtro().raio ?? 10;
    this.filtro.update((f) => ({ ...f, e: undefined, lat: l.lat, lon: l.lon, raio }));
    this.mapa?.enquadrar(bboxDoCirculo(l, raio * 1000));
  }

  protected limparLugar(): void {
    this.nomeLugar.set(null);
    this.filtro.update((f) => ({ ...f, e: undefined, lat: undefined, lon: undefined, raio: undefined }));
    this.mapa?.enquadrar([-51.05, -22.93, -39.85, -14.22]);
  }

  protected mudarRaio(valor: string): void {
    const raio = Number(valor);
    this.filtro.update((f) => ({ ...f, raio }));
    const f = this.filtro();
    if (f.lat !== undefined && f.lon !== undefined) this.mapa?.enquadrar(bboxDoCirculo({ lat: f.lat, lon: f.lon }, raio * 1000));
  }

  protected aplicarTermos(texto: string): void {
    this.filtro.update((f) => ({ ...f, termos: separarTermos(texto) }));
  }

  protected alternarRede(r: FonteSentimento, ligada: boolean): void {
    this.filtro.update((f) => {
      const redes = ligada ? [...f.redes, r] : f.redes.filter((x) => x !== r);
      return { ...f, redes: FONTES_SENTIMENTO.filter((x) => redes.includes(x)) };
    });
  }

  protected mudarDias(valor: string): void {
    this.filtro.update((f) => ({ ...f, dias: Number(valor) }));
  }

  protected pct(n: number): string {
    const t = this.totais().total;
    return t ? `${Math.round((n / t) * 100)}%` : '';
  }

  protected dataHora(iso: string): string {
    return new Date(iso).toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'America/Sao_Paulo',
    });
  }

  protected baixarCsv(): void {
    const posts = this.posts.dado()?.posts ?? [];
    const blob = new Blob([postsParaCsv(posts)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = this.doc.createElement('a');
    a.href = url;
    a.download = `sentimentos-saude-mg-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

function situacao(c: ColetaSentimentoDTO): string {
  if (!c.ultimaEm) return 'ainda sem coleta';
  const quando = new Date(c.ultimaEm).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'America/Sao_Paulo',
  });
  return c.ativa ? `atualizado em ${quando}` : `última coleta em ${quando} (a mais recente falhou)`;
}
