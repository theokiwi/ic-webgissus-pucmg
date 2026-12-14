import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { COR_PROTEGIDA, USO_SOLO, VIAS } from '../../core/camadas-osm';
import { EstadoService } from '../../core/estado.service';
import { EXAGEROS, PreferenciasMapaService, type CamadasOsm } from '../../core/preferencias-mapa.service';
import { VersaoService } from '../../core/versao.service';
import { RuaService } from '../rua/rua.service';

/**
 * Botões do mapa abaixo do zoom: 2D/3D, camadas e opções, Street View e (no 3D) girar a câmera.
 * Os mesmos nos dois modos (ADR 0011).
 */
@Component({
  selector: 'app-controles-mapa',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button type="button" class="ferramentas" [attr.aria-expanded]="expandido()" aria-controls="ferramentas-mapa"
      (click)="expandido.set(!expandido()); aberto.set(false)">Opções {{ expandido() ? '−' : '+' }}</button>
    <div class="pilha" id="ferramentas-mapa" [class.expandida]="expandido()">
      <button type="button" class="ctl modo" (click)="alternarModo()" [attr.aria-label]="prefs.modo() === '3d' ? 'Voltar ao mapa 2D' : 'Ver em 3D'" [title]="prefs.modo() === '3d' ? 'Voltar ao mapa 2D' : 'Ver em 3D'">
        {{ prefs.modo() === '3d' ? '2D' : '3D' }}
      </button>
      <button type="button" class="ctl" (click)="aberto.set(!aberto())" [attr.aria-expanded]="aberto()" aria-controls="menu-camadas" title="Camadas e opções" aria-label="Camadas e opções">
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M12 3 2 8.5 12 14l10-5.5L12 3Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="m2 13 10 5.5L22 13" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>
      </button>
      <button type="button" class="ctl" [class.ativo]="rua.escolhendo()" (click)="alternarEscolhaRua()" title="Ver a rua (Street View)" aria-label="Ver a rua: toque num ponto do mapa" [attr.aria-pressed]="rua.escolhendo()">
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><circle cx="12" cy="5" r="2.6" fill="currentColor"/><path d="M9 9.5h6l-1 6h-1.2l-.8 6h-1l-.8-6H10l-1-6Z" fill="currentColor"/></svg>
      </button>
      @if (prefs.modo() === '3d') {
        <button type="button" class="ctl" [class.ativo]="girando()" (click)="girar.emit(!girando())" title="Girar em volta" aria-label="Girar a câmera em volta do centro" [attr.aria-pressed]="girando()">
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.34-5.66" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M20 4v5h-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </button>
      }
      @if (versao.versao(); as v) {
        <button type="button" class="ctl versao" (click)="versao.abrirEscolha()" title="Trocar a versão do mapa" aria-label="Versão {{ v }}: trocar">
          {{ v === 'completa' ? 'Completa' : 'Gratuita' }}
        </button>
      }
    </div>

    @if (aberto()) {
      <section id="menu-camadas" class="menu" aria-label="Camadas e opções do mapa">
        <header>
          <h2>Camadas e opções</h2>
          <button type="button" class="fechar" (click)="aberto.set(false)" aria-label="Fechar">×</button>
        </header>

        <fieldset>
          <legend>Visão</legend>
          <div class="seg">
            <button type="button" [class.on]="prefs.modo() === '2d'" (click)="prefs.modo.set('2d')">Mapa 2D</button>
            <button type="button" [class.on]="prefs.modo() === '3d'" (click)="prefs.modo.set('3d')">Globo 3D</button>
          </div>
        </fieldset>

        <fieldset>
          <legend>Camadas do OpenStreetMap</legend>
          @for (c of camadasOsm; track c.chave) {
            <label class="linha">
              <input type="checkbox" [checked]="prefs.camadas()[c.chave]" (change)="prefs.alternarCamada(c.chave)" />
              <span class="amostra" [style.background]="c.cor"></span>
              {{ c.rotulo }}
            </label>
          }
          @if (prefs.camadas().usoSolo) {
            <ul class="legenda">
              @for (u of usoSolo; track u.classe) {
                <li><span class="amostra" [style.background]="u.cor"></span>{{ u.rotulo }}</li>
              }
            </ul>
          }
        </fieldset>

        @if (prefs.modo() === '3d') {
          <fieldset>
            <legend>Globo 3D</legend>
            <div class="seg">
              <button type="button" [class.on]="o().base === 'satelite'" (click)="prefs.definir3d('base', 'satelite')">Satélite</button>
              <button type="button" [class.on]="o().base === 'ruas'" (click)="prefs.definir3d('base', 'ruas')">Ruas</button>
            </div>
            <label class="linha">
              <input type="checkbox" [checked]="o().predios" (change)="prefs.definir3d('predios', !o().predios)" [disabled]="!temIon()" />
              {{ versao.completa() ? 'Prédios fotorrealistas (Google)' : 'Prédios 3D (OpenStreetMap)' }}
            </label>
            <label class="linha">
              Relevo
              <select [value]="o().exagero" (change)="mudarExagero($event)">
                @for (e of exageros; track e) {
                  <option [value]="e">{{ e === 1 ? 'real' : 'exagerado ' + e.toString().replace('.', ',') + '×' }}</option>
                }
              </select>
            </label>
            <label class="linha">
              <input type="checkbox" [checked]="o().luzSolar" (change)="prefs.definir3d('luzSolar', !o().luzSolar)" />
              Luz do sol e sombras
            </label>
            @if (o().luzSolar) {
              <label class="linha">
                <span class="hora">{{ horaTexto() }}</span>
                <input type="range" min="5" max="19" step="0.25" [value]="o().hora" (input)="mudarHora($event)" aria-label="Hora do dia" />
              </label>
            }
            @if (!temIon()) {
              <p class="aviso">Sem token do Cesium ion: relevo e imagens abertos, sem prédios 3D.</p>
            }
          </fieldset>
        }

        <fieldset>
          <legend>Versão</legend>
          <div class="seg">
            <button type="button" [class.on]="versao.versao() === 'gratuita'" (click)="versao.escolher('gratuita')">Gratuita</button>
            <button type="button" [class.on]="versao.versao() === 'completa'" (click)="versao.escolher('completa')">Completa</button>
          </div>
        </fieldset>
      </section>
    }
  `,
  styles: `
    :host { position: absolute; z-index: 6; top: 132px; right: 10px; display: block; }
    .pilha { display: flex; flex-direction: column; gap: 8px; align-items: flex-end; }
    .ctl {
      width: 36px; height: 36px; display: grid; place-items: center; padding: 0; cursor: pointer;
      background: #fff; color: #263238; border: 0; border-radius: 4px; box-shadow: 0 0 0 2px rgba(0,0,0,.1); font: 700 0.8125rem/1 system-ui, sans-serif;
    }
    .ctl:hover { background: #f2f2f2; }
    .ctl.ativo { background: #1565c0; color: #fff; }
    .ctl.modo { color: #1565c0; }
    .ctl.versao { width: auto; height: 28px; padding: 0 8px; font-size: 0.6875rem; letter-spacing: 0.02em; color: #1565c0; }
    .menu {
      position: absolute; top: 0; right: 46px; width: min(300px, calc(100vw - 70px)); max-height: calc(100dvh - 150px); overflow: auto;
      background: var(--superficie); color: var(--texto); border-radius: 12px; padding: 0.5rem 0.75rem 0.75rem; box-shadow: 0 4px 20px rgba(0,0,0,.35);
    }
    header { display: flex; align-items: center; justify-content: space-between; }
    h2 { margin: 0; font-size: 0.9375rem; }
    .fechar { min-width: 36px; min-height: 36px; font-size: 1.375rem; border: 0; background: none; color: inherit; cursor: pointer; }
    fieldset { border: 0; border-top: 1px solid var(--borda); margin: 0.5rem 0 0; padding: 0.5rem 0 0; }
    legend { font-size: 0.75rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.03em; opacity: 0.75; padding: 0; }
    .linha { display: flex; align-items: center; gap: 0.5rem; min-height: 36px; font-size: 0.875rem; }
    .linha select, .linha input[type=range] { margin-left: auto; }
    .seg { display: flex; gap: 4px; margin: 0.25rem 0; }
    .seg button { flex: 1; min-height: 34px; border: 1px solid var(--borda-forte); background: var(--superficie); color: inherit; border-radius: 8px; cursor: pointer; font: inherit; font-size: 0.8125rem; }
    .seg button.on { background: var(--primaria); border-color: var(--primaria); color: #fff; }
    .amostra { display: inline-block; width: 14px; height: 14px; border-radius: 3px; flex: none; }
    .legenda { list-style: none; margin: 0 0 0.25rem 1.5rem; padding: 0; font-size: 0.8125rem; display: grid; grid-template-columns: 1fr 1fr; gap: 2px 8px; }
    .legenda li { display: flex; align-items: center; gap: 0.375rem; }
    .hora { min-width: 3.5rem; font-variant-numeric: tabular-nums; }
    .ferramentas { display: none; }
    fieldset, .linha select, .linha input { min-width: 0; }
    @media (max-width: 900px), (max-height: 530px) {
      :host { top: 6px !important; right: 54px; z-index: 10; }
      .ferramentas { display: block; min-height: 44px; width: 92px; border-radius: 12px; border: 1px solid var(--borda);
        background: white; font: 600 .875rem system-ui; color: #0c326f; cursor: pointer; }
      .pilha { display: none; }
      .pilha.expandida {
        display: flex; position: absolute; right: -46px; top: 50px; width: max-content;
        flex-direction: row; flex-wrap: wrap; max-width: calc(100vw - 16px); padding: 8px; gap: 6px;
        border-radius: 12px; background: white; box-shadow: 0 3px 14px #102d5733;
      }
      .ctl, .fechar, .seg button { min-width: 44px; min-height: 44px; }
      .menu { right: -46px; top: 50px; width: min(340px, calc(100vw - 16px)); max-height: calc(100dvh - 132px); }
      .linha, .seg { flex-wrap: wrap; }
      .linha select, .linha input[type=range] { max-width: 100%; }
      .legenda { grid-template-columns: 1fr; }
    }
    .aviso { margin: 0.25rem 0 0; font-size: 0.75rem; opacity: 0.8; }
  `,
})
export class ControlesMapaComponent {
  protected readonly prefs = inject(PreferenciasMapaService);
  protected readonly versao = inject(VersaoService);
  protected readonly rua = inject(RuaService);
  private readonly estado = inject(EstadoService);

  readonly girando = input(false);
  readonly girar = output<boolean>();

  protected readonly expandido = signal(false);
  protected readonly aberto = signal(false);
  protected readonly o = this.prefs.opcoes3d;
  protected readonly exageros = EXAGEROS;
  protected readonly usoSolo = USO_SOLO;
  protected readonly temIon = computed(() => Boolean(this.estado.meta.dado()?.mapas?.cesiumIon));
  protected readonly camadasOsm: { chave: keyof CamadasOsm; rotulo: string; cor: string }[] = [
    { chave: 'rodovias', rotulo: 'Rodovias e avenidas principais', cor: VIAS.rodovia.cor },
    { chave: 'protegidas', rotulo: 'Áreas protegidas', cor: COR_PROTEGIDA },
    { chave: 'usoSolo', rotulo: 'Uso do solo', cor: USO_SOLO[0].cor },
  ];

  protected readonly horaTexto = computed(() => {
    const h = this.o().hora;
    return `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.round((h % 1) * 60)).padStart(2, '0')}`;
  });

  protected alternarModo(): void {
    this.prefs.modo.update((m) => (m === '3d' ? '2d' : '3d'));
  }

  protected alternarEscolhaRua(): void {
    this.expandido.set(false);
    this.aberto.set(false);
    this.rua.escolhendo.update((v) => !v);
  }

  protected mudarExagero(e: Event): void {
    this.prefs.definir3d('exagero', Number((e.target as HTMLSelectElement).value));
  }

  protected mudarHora(e: Event): void {
    this.prefs.definir3d('hora', Number((e.target as HTMLInputElement).value));
  }
}
