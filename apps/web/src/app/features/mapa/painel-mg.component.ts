import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CATEGORIAS } from '@webgissus/domain';
import { EstadoService } from '../../core/estado.service';
import { TEMAS } from '../../core/temas';
import { AVISO_INDEPENDENCIA } from '../../shared/aviso-independencia';
import { ControleSetoresComponent } from '../../shared/controle-setores.component';
import { decimal, numero } from '../../shared/formatadores';
import { CabecalhoPainelComponent } from './cabecalho-painel.component';
import { BuscaGlobalComponent } from './busca-global.component';
import { BuscaLugarComponent } from './busca-lugar.component';
import { PesquisaTipoComponent } from './pesquisa-tipo.component';
import { SeletoresComponent } from './seletores.component';

/** Painel da visão MG / macrorregião / região de saúde. */
@Component({
  selector: 'app-painel-mg',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CabecalhoPainelComponent, BuscaLugarComponent, BuscaGlobalComponent, SeletoresComponent, PesquisaTipoComponent, ControleSetoresComponent, RouterLink],
  template: `
    @if (!dados()) {
      <div class="identidade">Saúde MG</div>
    <section class="secao busca" aria-labelledby="t-encontrar">
      <h2 class="secao-titulo" id="t-encontrar">Onde você quer buscar?</h2>
      <p>Escolha um lugar em Minas Gerais para ver as unidades do SUS na região.</p>
      <app-busca-lugar />
      <button type="button" class="btn perto" (click)="estado.pertoDeMim()">
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
          <path fill="currentColor" d="M12 2a7 7 0 0 0-7 7c0 5.25 7 13 7 13s7-7.75 7-13a7 7 0 0 0-7-7Zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5Z" />
        </svg>
        Usar minha localização
      </button>
      <h3>Já sabe o nome?</h3>
      <app-busca-global />
      @if (cidades().length) {
        <h3 id="t-cidades">Cidades mais populosas</h3>
        <ul class="cidades" aria-labelledby="t-cidades">
          @for (c of cidades(); track c.cd) {
            <li><button type="button" (click)="estado.selecionarMunicipio(c.cd)"><b>{{ c.nome }}</b>{{ num(c.totalEstabelecimentos) }} unidades</button></li>
          }
        </ul>
      }
    </section>

    } @else {
    <app-cabecalho-painel />
    <div class="modos" role="group" aria-label="Dados de MG">
      @for (item of abas; track item) {
        <button type="button" [attr.aria-pressed]="aba() === item" (click)="aba.set(item)">{{ item }}</button>
      }
    </div>
    <app-seletores />
    @if (aba() === 'Visão geral') {
    <section class="secao" aria-labelledby="t-numeros">
      <h2 class="secao-titulo" id="t-numeros">{{ nomeRecorte() }} em números</h2>
      <div class="resumo">
        <div><b>{{ num(totais().municipios) }}</b> municípios</div>
        <div><b>{{ num(totais().estabelecimentos) }}</b> unidades</div>
        <div><b>{{ num(totais().populacao) }}</b> habitantes</div>
      </div>
      <h3>Unidades por categoria</h3>
      <ul class="cats" aria-label="Estabelecimentos por categoria">
        @for (c of categorias; track c.slug) {
          @if (totais().porCategoria[c.slug]; as n) {
            <li>{{ c.rotulo }}<b>{{ num(n) }}</b>
              <span class="trilho" aria-hidden="true"><i [style.background]="c.cor" [style.width.%]="100 * n / totais().estabelecimentos"></i></span>
            </li>
          }
        }
      </ul>
    </section>

    } @else if (aba() === 'Mapa') {
    <section class="secao" aria-labelledby="t-mapa">
      <h2 id="t-mapa">O que você quer visualizar?</h2>
      <div class="abas" role="group" aria-labelledby="t-mapa">
        @for (t of temas; track t.id) {
          <button type="button" [attr.aria-pressed]="t.id === tema().id"
            [class.ativa]="t.id === tema().id" (click)="estado.definirTema(t.id)">
            <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              @switch (t.id) {
                @case ('populacao') { <path d="M3 21v-2a6 6 0 0 1 12 0v2M9 3a4 4 0 1 0 0 8 4 4 0 1 0 0-8M16 4q6 3 0 7m1 3q5 1 4 7"/> }
                @case ('densidade') { <path d="M3 3h18v18H3zM9 3v18M15 3v18M3 9h18M3 15h18"/> }
                @case ('total') { <path d="M4 21V3h16v18zM12 6v8M8 10h8M10 21v-4h4v4"/> }
                @case ('por10mil') { <path d="M3 4v17h18M7 16l5-5 3 3 6-7M15 7h6v6"/> }
              }
            </svg>
            {{ t.rotulo }}
          </button>
        }
      </div>
      <div class="escala" aria-hidden="true">@for (cor of tema().cores; track cor) { <i [style.background]="cor"></i> }</div>
      <div class="limites"><span>Menor valor</span><span>Maior valor</span></div>
      <small>Abra a legenda no mapa para ver os intervalos.</small>
      <h3>Camadas adicionais</h3>
      <app-controle-setores />
    </section>
    } @else {
    <section class="secao" aria-labelledby="titulo-lista">
      <app-pesquisa-tipo />
      <details class="cartao">
        <summary>Comparar macrorregiões de MG</summary>
        <p class="muted">Total de unidades do SUS em cada macrorregião. Selecione uma para filtrar o ranking.</p>
        <ul class="lista">
          @if (estado.listaMunicipios().length) {
            @for (m of comparacao(); track m.cd) {
              <li><button type="button" (click)="estado.selecionarMacro(m.cd)">{{ m.nome }}<b>{{ num(m.unidades) }}</b></button></li>
            }
          }
        </ul>
      </details>
      <h2 id="titulo-lista">Ranking de municípios</h2>
      <label for="indicador">Indicador do mapa e do ranking</label>
      <select id="indicador" (change)="estado.definirTema($any($event.target).value)">
        @for (t of temas; track t.id) { <option [value]="t.id" [selected]="tema().id === t.id">{{ t.rotulo }}</option> }
      </select>
      <small>{{ nomeRecorte() }} · Até 100 municípios · {{ tema().unidade }}</small>
      <ul class="lista" aria-labelledby="titulo-lista">
        @for (r of estado.ranking(); track r.m.cd; let i = $index) {
          <li>
            <button type="button" (click)="estado.selecionarMunicipio(r.m.cd)">
              <span class="pos">{{ i + 1 }}</span>
              <span class="nome">{{ r.m.nome }}</span>
              <b>{{ valor(r.v) }}</b>
            </button>
          </li>
        } @empty {
          <li class="muted vazio">Nenhum município para exibir.</li>
        }
      </ul>
    </section>
    }
    }
      <footer class="fonte muted">
        <p>{{ aviso }}</p>
        <p>
          Malha e população: IBGE · Estabelecimentos: CNES/DATASUS (apenas os que atendem pelo SUS). Mapa base: © OpenStreetMap,
          OpenFreeMap.
        </p>
        <p><a routerLink="/sobre">Sobre e fontes dos dados</a> · <a routerLink="/privacidade">Privacidade</a></p>
      </footer>
  `,
  styles: `
    :host { display: block; }
    .identidade { display: none; color: var(--primaria); font-weight: 700; font-size: .875rem; }
    @media (max-width: 940px) { .identidade { display: block; margin-bottom: 8px; } }
    .busca { border: 0; padding-top: 0; }
    .busca h2 { font-size: 1.4rem; letter-spacing: -.03em; text-transform: none; color: #0c326f; }
    .busca p, h3 { margin: 0; }
    .busca p { color: var(--texto-suave); }
    h3 { font-size: 1rem; border-top: 1px solid var(--borda); padding-top: 18px; margin-top: 8px; }
    .cidades { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
    .cidades button {
      width: 100%; min-height: 56px; padding: 8px 12px; border: 1px solid var(--borda); border-radius: 12px; background: var(--superficie);
      color: var(--texto-suave); font: inherit; font-size: 0.8125rem; text-align: left; cursor: pointer;
    }
    .cidades b { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--texto); font-size: 0.875rem; }
    .cidades button:hover { border-color: var(--primaria); background: var(--destaque); }
    .perto { display: flex; align-items: center; justify-content: center; gap: 0.5rem; width: 100%; min-height: 48px; font-size: 1rem; }
    .abas { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
    .abas button {
      min-height: 44px; border: 1px solid var(--borda); background: var(--superficie); color: var(--texto);
      border-radius: 8px; font: inherit; font-size: 0.8125rem; cursor: pointer; padding: 0 6px;
    }
    .abas button:hover { border-color: var(--borda-forte); }
    .abas button.ativa { background: var(--primaria); border-color: var(--primaria); color: #fff; font-weight: 600; }
    .resumo { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }
    .resumo div {
      background: var(--destaque); border-radius: 8px; padding: 0.5rem 0.25rem;
      font-size: 0.75rem; text-align: center; color: var(--texto-suave);
    }
    .resumo b { display: block; font-size: 1.0625rem; color: var(--texto); }
    .cats { list-style: none; margin: 0; padding: 0; font-size: 0.8125rem; }
    .cats li { display: grid; grid-template-columns: 1fr auto; gap: 5px; padding: 6px 0; }
    .trilho { grid-column: span 2; background: #edf2f8; height: 6px; border-radius: 6px; }
    .trilho i { display: block; height: 100%; min-width: 2px; border-radius: inherit; }
    .modos { display: flex; padding: 4px; background: #eef3fa; border-radius: 14px; margin-bottom: 12px; }
    .modos button { flex: 1; min-height: 44px; border: 0; background: transparent; font: inherit; font-size: .88rem; color: var(--texto); cursor: pointer; }
    .modos [aria-pressed=true] { background: white; color: var(--primaria); font-weight: 700; border-radius: 10px; box-shadow: 0 2px 5px #16356622; }
    .abas button { display: grid; justify-items: center; align-content: center; gap: 5px; padding: 10px; min-height: 84px; }
    .escala, .limites { display: flex; justify-content: space-between; }
    .escala { border-radius: 6px; overflow: hidden; height: 12px; }
    .escala i { flex: 1; }
    .limites { font-size: .8rem; margin-top: -8px; }
    summary { cursor: pointer; padding: 14px 0; font-weight: 600; }
    h2 { font-size: 1.1rem; margin: 0; }
    app-seletores { margin-bottom: 12px; }
    @media(max-width: 400px) {
      .resumo { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .resumo div:last-child { grid-column: span 2; }
      .modos button { padding: 0 3px; }
      .abas button { padding: 8px 4px; }
    }
    .cats b { margin-left: auto; }
    .pos { min-width: 1.75rem; color: var(--texto-suave); font-size: 0.75rem; font-variant-numeric: tabular-nums; }
    .lista b { font-variant-numeric: tabular-nums; }
    .vazio { padding: 0.5rem 0; }
    .fonte { font-size: 0.75rem; }
    .fonte p { margin: 0 0 0.375rem; }
  `,
})
export class PainelMgComponent {
  readonly dados = input(false);
  protected readonly estado = inject(EstadoService);
  protected readonly temas = TEMAS;
  protected readonly categorias = CATEGORIAS;
  protected readonly tema = this.estado.temaDef;
  protected readonly totais = this.estado.totaisRecorte;
  protected readonly num = numero;
  protected readonly aviso = AVISO_INDEPENDENCIA;

  /** Atalhos da tela inicial. */
  protected readonly cidades = computed(() =>
    [...this.estado.listaMunicipios()].sort((a, b) => (b.populacao ?? 0) - (a.populacao ?? 0)).slice(0, 6),
  );

  /** "Minas Gerais", ou o nome da macrorregião / região de saúde escolhida nos filtros avançados. */
  protected readonly nomeRecorte = computed(() => {
    const s = this.estado.selecao();
    const macro = this.estado.macros().find((m) => m.cd === s.macro);
    const regiao = macro?.regioes.find((r) => r.cd === s.regiao);
    return regiao?.nome ?? macro?.nome ?? 'Minas Gerais';
  });

  protected readonly abas = ['Visão geral', 'Mapa', 'Análise'] as const;
  protected readonly aba = signal<typeof this.abas[number]>(this.estado.rota().tipo === null ? 'Visão geral' : 'Análise');
  protected readonly comparacao = computed(() => {
    const municipios = this.estado.listaMunicipios();
    return this.estado.macros().map(macro => ({
      ...macro,
      unidades: municipios.filter(m => m.cdMacro === macro.cd)
        .reduce((total, m) => total + m.totalEstabelecimentos, 0),
    })).sort((a, b) => b.unidades - a.unidades);
  });

  protected valor(v: number | null): string {
    return v === null ? '—' : this.tema().casas ? decimal(v, this.tema().casas) : numero(v);
  }
}
