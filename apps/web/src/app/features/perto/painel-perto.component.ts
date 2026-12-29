import { afterNextRender, ChangeDetectionStrategy, Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { CATEGORIAS, categoria, situacaoFuncionamento, type ProximoDTO } from '@webgissus/domain';
import { DeslizanteComponent } from '../../shared/deslizante.component';
import { distancia, duracao, numero } from '../../shared/formatadores';
import { BuscaLugarComponent } from '../mapa/busca-lugar.component';
import { CaminhadaComponent } from './caminhada.component';
import { descreverMudanca, rotuloSituacao } from '../../shared/situacao';
import { EstadoService } from '../../core/estado.service';
import { RAIOS_KM, type RaioKm } from '../../core/estado-url';

export function formatarRaio(km: RaioKm): string {
  return km < 1 ? `${Math.round(km * 1000)} m` : `${km} km`;
}

/** Painel "Perto de mim": estabelecimentos dentro de um raio a partir de um ponto (GET /api/estabelecimentos/proximos). */
@Component({
  selector: 'app-painel-perto',
  imports: [BuscaLugarComponent, CaminhadaComponent, DeslizanteComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header class="cab">
      <h1>{{ onde() ? 'Perto de ' + onde() : 'Perto de mim' }}</h1>
      <button type="button" class="btn sec mini" (click)="estado.irParaMg()">Sair</button>
    </header>

    <div class="emergencia" role="note">
      <a class="btn" href="tel:192">Emergência: ligue 192 <span>(SAMU)</span></a>
      <button type="button" class="btn" [disabled]="!ponto()" [attr.aria-pressed]="cat() === 'urgencia'" (click)="aba.set('unidades'); estado.filtrarCategoria('urgencia')">
        Ver urgências perto
      </button>
    </div>

    @if (!ponto()) {
      <section class="origem" aria-live="polite">
        @if (loc.status() === 'buscando') {
          <p><span class="giro" aria-hidden="true"></span> Buscando sua localização…</p>
        } @else {
          <p>Para listar os estabelecimentos dentro do raio, informe onde você está.</p>
        }
        @if (loc.erro(); as e) {
          <p class="erro" role="alert">{{ e }}</p>
        }
        <div class="acoes">
          <button type="button" class="btn" [disabled]="loc.status() === 'buscando'" (click)="estado.atualizarPosicao()">
            Usar minha localização
          </button>
          <button type="button" class="btn sec" (click)="estado.escolherNoMapa('perto')">Escolher no mapa</button>
        </div>
        <p class="ou muted">ou digite onde você está</p>
        <app-busca-lugar />
      </section>
    } @else {
      <details class="outro-lugar">
        <summary>Mudar o ponto de partida</summary>
        <div class="acoes">
          <button type="button" class="btn sec mini" [disabled]="loc.status() === 'buscando'" (click)="estado.atualizarPosicao()">Usar minha localização</button>
          <button type="button" class="btn sec mini" (click)="estado.escolherNoMapa('perto')">Escolher no mapa</button>
        </div>
        <app-busca-lugar />
      </details>
      @if (loc.erro(); as e) {
        <p class="erro" role="alert">{{ e }}</p>
      }

      <app-deslizante
        rotulo="Raio de busca"
        [valor]="indiceRaio()"
        [min]="0"
        [max]="raios.length - 1"
        [marcas]="marcasRaio"
        [formatar]="formatarIndice"
        (mudar)="estado.definirRaio(raios[$event])"
      />

      @if (estado.rotasDisponiveis()) {
        <div class="segmentado" role="group" aria-label="O que ver neste raio">
          <button type="button" [attr.aria-pressed]="aba() === 'unidades'" (click)="aba.set('unidades')">Unidades</button>
          <button type="button" [attr.aria-pressed]="aba() === 'ape'" (click)="abrirAPe()">Andar a pé</button>
        </div>
      }

      @if (mostraAPe()) {
        <!-- Carregado à parte: as ruas a pé (ADR 0014) só pesam para quem abre essa aba. -->
        @defer {
          <app-caminhada />
        } @placeholder {
          <p class="muted">Carregando…</p>
        }
      } @else {
        <input
          type="search"
          class="campo-busca"
          aria-label="Filtrar neste raio por nome da unidade ou bairro"
          placeholder="Nome da unidade ou bairro…"
          [value]="q()"
          (input)="estado.filtrarTexto($any($event.target).value)"
        />

        <details class="filtros">
          <summary>Filtros @if (filtrosAtivos(); as n) { <span class="conta">{{ n }}</span> }</summary>
          <h2 class="sub" id="titulo-cat-perto">Categoria</h2>
          <div class="grade-opcoes" role="group" aria-labelledby="titulo-cat-perto">
            <button type="button" [attr.aria-pressed]="!cat()" (click)="estado.filtrarCategoria(null)">Todas</button>
            @for (c of categorias; track c.slug) {
              <button type="button" [attr.aria-pressed]="cat() === c.slug" (click)="estado.filtrarCategoria(c.slug)">
                <span class="sw" [style.background]="c.cor" aria-hidden="true"></span>{{ c.rotulo }}
              </button>
            }
          </div>
          <h2 class="sub" id="titulo-rede-perto">Rede</h2>
          <div class="segmentado" role="group" aria-labelledby="titulo-rede-perto">
            <button type="button" [attr.aria-pressed]="rede() === 'todas'" (click)="estado.filtrarRede('todas')">Todas</button>
            <button type="button" [attr.aria-pressed]="rede() === 'publica'" (click)="estado.filtrarRede('publica')">Pública (SUS)</button>
            <button type="button" [attr.aria-pressed]="rede() === 'privada'" (click)="estado.filtrarRede('privada')">Privada</button>
          </div>
        </details>

        <div aria-live="polite" class="status">
          @if (estado.perto.carregando()) {
            <p class="muted">Buscando estabelecimentos…</p>
          } @else if (estado.perto.dado()) {
            <p class="muted">
              {{ numero(linhas().length) }} {{ linhas().length === 1 ? 'estabelecimento' : 'estabelecimentos' }} em até
              {{ formatarRaio(raio()) }} (distância em linha reta)
            </p>
          }
        </div>
        @if (estado.perto.erro(); as e) {
          <p class="erro" role="alert">{{ e }}</p>
          <button type="button" class="btn sec" (click)="estado.tentarNovamente()">Tentar novamente</button>
        }

        @if (estado.perto.dado()) {
          @if (linhas().length === 0) {
            <section class="vazio">
              <p>Nenhum estabelecimento{{ cat() || q() || rede() !== 'todas' ? ' com esses filtros' : '' }} em até {{ formatarRaio(raio()) }} deste ponto.</p>
              @if (proximoRaio(); as prox) {
                <button type="button" class="btn" (click)="estado.ampliarRaio()">Ampliar para {{ formatarRaio(prox) }}</button>
              } @else {
                <p class="muted">Tente escolher outro ponto ou limpar os filtros.</p>
              }
            </section>
          } @else {
            <ol class="resultados" aria-label="Estabelecimentos no raio selecionado">
              @for (i of linhas(); track i.p.cnes) {
                <li>
                  <button type="button" (click)="estado.abrirEstabelecimento(i.p.cnes)">
                    <span class="ordem" [style.background]="i.cor" aria-hidden="true">{{ i.n }}</span>
                    <span class="corpo">
                      <span class="nome">{{ i.p.nome }}</span>
                      <span class="muted linha">{{ i.rotulo }} · {{ i.p.municipio }}</span>
                      <span class="linha">
                        <span class="situacao" [attr.data-estado]="i.estado">{{ i.situacao }}</span>
                        @if (i.mudanca) {
                          <span class="muted"> · {{ i.mudanca }}</span>
                        }
                      </span>
                    </span>
                    <span class="dists">
                      <b class="dist">{{ i.dist }}</b>
                      @if (i.ape) {
                        <span class="ape" [class.fora]="i.ape.fora">{{ i.ape.texto }}</span>
                      }
                    </span>
                  </button>
                </li>
              }
            </ol>
            @if (proximoRaio(); as prox) {
              <button type="button" class="btn sec ampliar" (click)="estado.ampliarRaio()">Ampliar para {{ formatarRaio(prox) }}</button>
            }
          }
        }
      }
    }

    <p class="privacidade muted">
      Sua localização é usada só para esta consulta: não é guardada nem enviada a ninguém além da busca. A URL guarda o ponto
      com precisão reduzida (cerca de 10 m).
    </p>
  `,
  styles: `
    .cab { display: flex; justify-content: space-between; align-items: center; gap: 0.5rem; margin-bottom: 0.5rem; }
    h1 { font-size: 1.125rem; margin: 0; }
    .emergencia { display: flex; gap: 0.5rem; margin-bottom: 0.25rem; }
    .emergencia .btn { flex: 1 1 0; display: flex; align-items: center; justify-content: center; gap: 0.25rem; flex-wrap: wrap; padding: 0.25rem 0.5rem; border-radius: 12px; font-size: 0.8125rem; line-height: 1.2; text-align: center; text-decoration: none; }
    .emergencia a { background: #b71c1c; color: #fff; }
    .emergencia button { background: #fdecea; color: #7f1d1d; }
    .emergencia button[aria-pressed='true'] { box-shadow: inset 0 0 0 2px #b71c1c; }
    .btn:disabled { opacity: 0.55; cursor: not-allowed; }
    .acoes { display: flex; flex-wrap: wrap; gap: 0.5rem; margin: 0.5rem 0; }
    .acoes .btn { flex: 1 1 140px; }
    .origem { margin: 0.5rem 0; }
    .ou { margin: 0.75rem 0 0.25rem; font-size: 0.8125rem; text-align: center; }
    .outro-lugar { margin: 0 0 0.5rem; font-size: 0.875rem; }
    .outro-lugar summary { display: flex; align-items: center; min-height: 44px; cursor: pointer; color: var(--primaria); font-weight: 600; }
    .sub { font-size: 0.875rem; margin: 0.5rem 0 0.25rem; }
    app-deslizante, .segmentado, app-caminhada { margin: 0.75rem 0; }
    .filtros summary { display: flex; align-items: center; gap: 0.5rem; min-height: 44px; cursor: pointer; font-size: 0.875rem; font-weight: 600; color: var(--primaria); }
    .conta { min-width: 20px; padding: 0 6px; border-radius: 10px; background: var(--primaria); color: #fff; font-size: 0.75rem; line-height: 20px; text-align: center; }
    .campo-busca {
      width: 100%; min-height: 44px; padding: 0 0.75rem; border: 1px solid var(--borda-forte);
      border-radius: 8px; background: var(--superficie); color: var(--texto); font: inherit; font-size: 0.875rem;
    }
    .status p { margin: 0.5rem 0 0.25rem; font-size: 0.8125rem; }
    .resultados { list-style: none; margin: 0; padding: 0; border-top: 1px solid var(--borda); }
    .resultados li { border-bottom: 1px solid var(--borda); }
    .resultados button {
      display: flex; align-items: flex-start; gap: 0.625rem; width: 100%; min-height: 44px; padding: 0.5rem 0.25rem;
      background: transparent; border: 0; font: inherit; text-align: left; color: var(--texto); cursor: pointer;
    }
    .resultados button:hover { background: var(--destaque); }
    .ordem { flex: none; width: 24px; height: 24px; border-radius: 50%; color: #fff; font-size: 0.75rem; font-weight: 700; display: flex; align-items: center; justify-content: center; text-shadow: 0 0 2px rgba(0,0,0,.6); }
    .corpo { display: flex; flex-direction: column; gap: 1px; flex: 1; min-width: 0; }
    .linha { font-size: 0.8125rem; }
    .dists { flex: none; display: flex; flex-direction: column; align-items: flex-end; gap: 1px; }
    .dist { font-size: 0.875rem; white-space: nowrap; }
    .ape { font-size: 0.75rem; white-space: nowrap; color: #1b5e20; font-weight: 600; }
    .ape.fora { color: var(--texto-suave, #666); font-weight: 400; }
    .situacao { font-weight: 700; }
    .situacao[data-estado='aberto'], .situacao[data-estado='24h'] { color: #1b5e20; }
    .situacao[data-estado='fechado'] { color: #b71c1c; }
    .vazio { margin: 0.5rem 0; }
    .ampliar { width: 100%; margin-top: 0.5rem; }
    .privacidade { font-size: 0.75rem; margin-top: 1rem; }
    .giro { display: inline-block; width: 14px; height: 14px; border: 3px solid var(--borda-forte); border-top-color: var(--primaria); border-radius: 50%; animation: gira 0.8s linear infinite; vertical-align: middle; }
    @keyframes gira { to { transform: rotate(360deg); } }
  `,
})
export class PainelPertoComponent {
  protected readonly estado = inject(EstadoService);
  protected readonly loc = this.estado.localizacao;
  protected readonly categorias = CATEGORIAS;
  protected readonly raios = RAIOS_KM;
  protected readonly formatarRaio = formatarRaio;
  protected readonly numero = numero;

  protected readonly rede = computed(() => this.estado.rota().rede);
  protected readonly ponto = computed(() => this.estado.rota().ponto);
  protected readonly cat = computed(() => this.estado.rota().cat);
  protected readonly q = computed(() => this.estado.rota().q);
  protected readonly raio = computed(() => this.estado.rota().raio);
  protected readonly onde = computed(() => this.estado.rota().onde);

  /** O controle anda por posição na lista de raios: as distâncias (0,5 a 100 km) não caberiam numa escala linear. */
  protected readonly indiceRaio = computed(() => RAIOS_KM.indexOf(this.raio()));
  protected readonly marcasRaio = RAIOS_KM.map((km, valor) => ({ valor, rotulo: formatarRaio(km) }));
  protected readonly formatarIndice = (i: number): string => formatarRaio(RAIOS_KM[i]);

  protected readonly aba = signal<'unidades' | 'ape'>(this.estado.rota().ape ? 'ape' : 'unidades');
  protected readonly mostraAPe = computed(() => this.aba() === 'ape' && this.estado.rotasDisponiveis());
  protected readonly filtrosAtivos = computed(() => (this.cat() ? 1 : 0) + (this.rede() !== 'todas' ? 1 : 0));

  protected readonly proximoRaio = computed<RaioKm | null>(() => {
    const idx = RAIOS_KM.indexOf(this.raio());
    return idx >= 0 && idx < RAIOS_KM.length - 1 ? RAIOS_KM[idx + 1] : null;
  });

  private readonly agora = signal(new Date());

  /** Tempo a pé pela rede de cada unidade (só com a camada a pé carregada); a ordem segue a linha reta. */
  private readonly tempoAPe = computed(() => {
    const d = this.estado.caminhada.dado();
    if (!d) return null;
    const tempos = this.estado.temposAPe();
    const foraTexto = `mais de ${duracao(d.tempoMaxS)} a pé`;
    return (cnes: string) => {
      const t = tempos.get(cnes);
      return t === undefined ? { texto: foraTexto, fora: true } : { texto: `${duracao(t)} a pé`, fora: false };
    };
  });

  protected readonly linhas = computed(() =>
    this.estado.pertoFiltrado().map((p: ProximoDTO, idx) => {
      const sit = situacaoFuncionamento(p.horarios, p.sempreAberto, this.agora());
      return {
        p,
        n: idx + 1,
        cor: categoria(p.categoria).cor,
        rotulo: categoria(p.categoria).rotulo,
        dist: distancia(p.distanciaM),
        ape: this.tempoAPe()?.(p.cnes) ?? null,
        estado: sit.estado,
        situacao: rotuloSituacao(sit),
        mudanca: descreverMudanca(sit, this.agora()),
      };
    }),
  );

  /** Abrir a aba já liga a camada: quem entrou ali quer ver as ruas. */
  protected abrirAPe(): void {
    this.aba.set('ape');
    if (!this.estado.rota().ape) this.estado.definirCaminhada(true);
  }

  constructor() {
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      const t = setInterval(() => this.agora.set(new Date()), 60_000);
      destroyRef.onDestroy(() => clearInterval(t));
    });
  }
}