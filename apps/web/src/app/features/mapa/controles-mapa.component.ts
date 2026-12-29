import { ChangeDetectionStrategy, Component, inject, input, output, signal } from '@angular/core';
import { COR_PROTEGIDA, USO_SOLO, VIAS } from '../../core/camadas-osm';
import { EXAGEROS, PreferenciasMapaService, type CamadasOsm } from '../../core/preferencias-mapa.service';
import { VersaoService } from '../../core/versao.service';
import { DeslizanteComponent } from '../../shared/deslizante.component';
import { RuaService } from '../rua/rua.service';

/**
 * Botões do mapa abaixo do zoom: 2D/3D, camadas e opções, Street View e (no 3D) girar a câmera.
 * Os mesmos nos dois modos (ADR 0011).
 */
@Component({
  selector: 'app-controles-mapa',
  imports: [DeslizanteComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.aberto]': 'aberto()', '(document:keydown.escape)': 'aberto.set(false)' },
  template: `
    <div class="hud pilha" role="group" aria-label="Ferramentas do mapa">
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
    </div>

    @if (aberto()) {
      <section id="menu-camadas" class="menu" aria-label="Camadas e opções do mapa">
        <header>
          <h2>Camadas e opções</h2>
          <button type="button" class="fechar" (click)="aberto.set(false)" aria-label="Fechar">×</button>
        </header>

        <fieldset>
          <legend>Visão</legend>
          <div class="segmentado">
            <button type="button" [attr.aria-pressed]="prefs.modo() === '2d'" (click)="prefs.modo.set('2d')">Mapa 2D</button>
            <button type="button" [attr.aria-pressed]="prefs.modo() === '3d'" (click)="prefs.modo.set('3d')">Mapa 3D</button>
          </div>
        </fieldset>

        <fieldset>
          <legend>Camadas do OpenStreetMap</legend>
          @for (c of camadasOsm; track c.chave) {
            <label class="interruptor">
              <span class="nome-camada"><span class="amostra" [style.background]="c.cor"></span>{{ c.rotulo }}</span>
              <input type="checkbox" role="switch" [checked]="prefs.camadas()[c.chave]" (change)="prefs.alternarCamada(c.chave)" />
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
            <legend>Mapa 3D</legend>
            <div class="segmentado">
              <button type="button" [attr.aria-pressed]="o().base === 'satelite'" (click)="prefs.definir3d('base', 'satelite')">Satélite</button>
              <button type="button" [attr.aria-pressed]="o().base === 'ruas'" (click)="prefs.definir3d('base', 'ruas')">Ruas</button>
            </div>
            <label class="interruptor">
              {{ versao.completa() ? 'Prédios fotorrealistas (Google)' : 'Prédios (OpenStreetMap)' }}
              <input type="checkbox" role="switch" [checked]="o().predios" (change)="prefs.definir3d('predios', !o().predios)" />
            </label>
            <app-deslizante rotulo="Exagero do relevo" [valor]="exageros.indexOf($any(o().exagero))" [min]="0" [max]="exageros.length - 1"
              [marcas]="marcasExagero" [formatar]="formatarExagero" (mudar)="prefs.definir3d('exagero', exageros[$event])" />
            <label class="interruptor">
              Luz do sol pela hora
              <input type="checkbox" role="switch" [checked]="o().luzSolar" (change)="prefs.definir3d('luzSolar', !o().luzSolar)" />
            </label>
            @if (o().luzSolar) {
              <app-deslizante rotulo="Hora do dia" [valor]="o().hora" [min]="5" [max]="19" [passo]="0.25" [formatar]="horaTexto" (mudar)="prefs.definir3d('hora', $event)" />
            }
          </fieldset>
        }

        <fieldset>
          <legend>Versão</legend>
          <div class="segmentado">
            <button type="button" [attr.aria-pressed]="versao.versao() === 'gratuita'" (click)="versao.escolher('gratuita')">Gratuita</button>
            <button type="button" [attr.aria-pressed]="versao.versao() === 'completa'" (click)="versao.escolher('completa')">Completa</button>
          </div>
        </fieldset>
      </section>
    }
  `,
  styles: `
    :host { position: absolute; z-index: 6; top: calc(var(--topo) + 192px); right: 12px; display: block; }
    :host(.aberto) { z-index: 20; }
    .pilha { display: flex; flex-direction: column; border-radius: 14px; overflow: hidden; }
    .ctl {
      width: 44px; height: 44px; display: grid; place-items: center; padding: 0; cursor: pointer;
      background: none; color: inherit; border: 0; font: 700 0.875rem/1 system-ui, sans-serif;
    }
    .ctl + .ctl { border-top: 1px solid var(--hud-realce); }
    .ctl:hover { background: var(--hud-realce); }
    .ctl:focus-visible { outline-offset: -3px; }
    .ctl.ativo, .ctl[aria-expanded='true'] { background: var(--menta); color: var(--menta-texto); }
    .menu {
      position: absolute; top: -192px; right: 52px; width: min(320px, calc(100vw - 76px)); max-height: calc(100dvh - var(--topo) - 24px); overflow: auto;
      background: var(--superficie); color: var(--texto); border-radius: 16px; padding: 0.5rem 1rem 1rem; box-shadow: 0 10px 34px rgba(6, 20, 34, 0.35);
    }
    header { display: flex; align-items: center; justify-content: space-between; }
    h2 { margin: 0; font-size: 0.9375rem; }
    .fechar { min-width: 36px; min-height: 36px; font-size: 1.375rem; border: 0; background: none; color: inherit; cursor: pointer; }
    fieldset { border: 0; border-top: 1px solid var(--borda); margin: 0.5rem 0 0; padding: 0.5rem 0 0; }
    legend { font-size: 0.75rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.03em; opacity: 0.75; padding: 0; }
    .segmentado { margin: 0.375rem 0; }
    .amostra { display: inline-block; width: 14px; height: 14px; border-radius: 3px; flex: none; }
    .legenda { list-style: none; margin: 0 0 0.25rem 1.5rem; padding: 0; font-size: 0.8125rem; display: grid; grid-template-columns: 1fr 1fr; gap: 2px 8px; }
    .legenda li { display: flex; align-items: center; gap: 0.375rem; }
    .nome-camada { display: flex; align-items: center; gap: 0.5rem; }
    app-deslizante { margin: 0.25rem 0; }
    fieldset { min-width: 0; }
    @media (max-width: 900px) {
      /* Sem os botões de zoom, a coluna do mapa tem só bússola e localização. */
      :host { top: calc(var(--topo) + 104px); right: 12px; }
      .menu { position: fixed; z-index: 20; inset: auto 8px 8px 8px; width: auto; max-height: calc(100dvh - var(--topo) - 16px); }
    }
  `,
})
export class ControlesMapaComponent {
  protected readonly prefs = inject(PreferenciasMapaService);
  protected readonly versao = inject(VersaoService);
  protected readonly rua = inject(RuaService);

  readonly girando = input(false);
  readonly girar = output<boolean>();

  protected readonly aberto = signal(false);
  protected readonly o = this.prefs.opcoes3d;
  protected readonly exageros = EXAGEROS;
  protected readonly usoSolo = USO_SOLO;
  protected readonly camadasOsm: { chave: keyof CamadasOsm; rotulo: string; cor: string }[] = [
    { chave: 'rodovias', rotulo: 'Rodovias e avenidas principais', cor: VIAS.rodovia.cor },
    { chave: 'protegidas', rotulo: 'Áreas protegidas', cor: COR_PROTEGIDA },
    { chave: 'usoSolo', rotulo: 'Uso do solo', cor: USO_SOLO[0].cor },
  ];

  protected readonly marcasExagero = EXAGEROS.map((e, valor) => ({ valor, rotulo: e === 1 ? 'Real' : `${String(e).replace('.', ',')}×` }));
  protected readonly formatarExagero = (i: number): string => this.marcasExagero[i].rotulo;
  protected readonly horaTexto = (h: number): string =>
    `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.round((h % 1) * 60)).padStart(2, '0')}`;

  protected alternarModo(): void {
    this.prefs.modo.update((m) => (m === '3d' ? '2d' : '3d'));
  }

  protected alternarEscolhaRua(): void {
    this.aberto.set(false);
    this.rua.escolhendo.update((v) => !v);
  }
}
