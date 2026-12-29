import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, input, linkedSignal, output } from '@angular/core';

/** Ponto com nome na escala do controle; clicar nele leva o valor até lá. */
export interface MarcaDeslizante {
  valor: number;
  rotulo: string;
}

/** Espera depois da última seta do teclado antes de avisar (evita uma consulta à API por passo). */
const ATRASO_MS = 250;
let serie = 0;

/**
 * Controle deslizante com valor à vista e marcas clicáveis. `mudar` sai só quando o usuário solta (ou para de
 * usar as setas): o valor na tela acompanha o arrasto, mas quem ouve não recalcula a cada passo.
 */
@Component({
  selector: 'app-deslizante',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="topo">
      <label [attr.for]="id">{{ rotulo() }}</label>
      <output [attr.for]="id">{{ formatar()(atual()) }}</output>
    </div>
    <input
      type="range"
      [id]="id"
      [min]="min()"
      [max]="max()"
      [step]="passo()"
      [value]="atual()"
      [disabled]="desativado()"
      [style.--p.%]="pct(atual())"
      [attr.aria-valuetext]="formatar()(atual())"
      (input)="atual.set(+$any($event.target).value)"
      (change)="soltar(+$any($event.target).value)"
    />
    @if (marcas().length) {
      <div class="marcas">
        @for (m of marcas(); track m.valor; let primeira = $first, ultima = $last) {
          <button
            type="button"
            tabindex="-1"
            [class.primeira]="primeira"
            [class.ultima]="ultima"
            [class.ativa]="m.valor === atual()"
            [style.--p]="pct(m.valor) / 100"
            [disabled]="desativado()"
            [attr.aria-label]="rotulo() + ': ' + m.rotulo"
            (click)="soltar(m.valor)"
          >{{ m.rotulo }}</button>
        }
      </div>
    }
  `,
  styles: `
    :host { display: block; --polegar: 22px; }
    .topo { display: flex; align-items: baseline; justify-content: space-between; gap: 0.5rem; font-size: 0.875rem; }
    label { font-weight: 600; }
    output { font-weight: 700; color: var(--primaria); font-variant-numeric: tabular-nums; }
    input {
      appearance: none; display: block; width: 100%; height: 36px; margin: 0; background: none; cursor: pointer; touch-action: pan-y;
      --trilho: linear-gradient(to right, var(--primaria) var(--p), var(--borda) var(--p));
    }
    input::-webkit-slider-runnable-track { height: 6px; border-radius: 6px; background: var(--trilho); }
    input::-moz-range-track { height: 6px; border-radius: 6px; background: var(--trilho); }
    input::-webkit-slider-thumb {
      appearance: none; width: var(--polegar); height: var(--polegar); margin-top: -8px; border-radius: 50%;
      background: #fff; border: 3px solid var(--primaria); box-shadow: 0 1px 5px rgba(12, 32, 50, 0.3);
    }
    input::-moz-range-thumb {
      box-sizing: border-box; width: var(--polegar); height: var(--polegar); border-radius: 50%;
      background: #fff; border: 3px solid var(--primaria); box-shadow: 0 1px 5px rgba(12, 32, 50, 0.3);
    }
    input:focus-visible { outline: 3px solid var(--foco); outline-offset: 0; border-radius: 8px; }
    input:disabled { opacity: 0.5; cursor: not-allowed; }
    .marcas { position: relative; height: 26px; margin-top: -4px; }
    /* O centro do polegar anda de meia largura a (100% − meia largura): as marcas seguem a mesma conta. */
    .marcas button {
      position: absolute; top: 0; left: calc(var(--polegar) / 2 + var(--p) * (100% - var(--polegar))); transform: translateX(-50%);
      min-height: 26px; padding: 0 2px; border: 0; background: none; color: var(--texto-suave); font: inherit; font-size: 0.75rem;
      white-space: nowrap; cursor: pointer;
    }
    .marcas .primeira { left: 0; transform: none; }
    .marcas .ultima { left: auto; right: 0; transform: none; }
    .marcas button:hover { color: var(--primaria); text-decoration: underline; }
    .marcas .ativa { color: var(--primaria); font-weight: 700; }
  `,
})
export class DeslizanteComponent {
  readonly rotulo = input.required<string>();
  readonly valor = input.required<number>();
  readonly min = input.required<number>();
  readonly max = input.required<number>();
  readonly passo = input(1);
  readonly marcas = input<readonly MarcaDeslizante[]>([]);
  readonly formatar = input<(v: number) => string>(String);
  readonly desativado = input(false);
  readonly mudar = output<number>();

  protected readonly id = `deslizante-${++serie}`;
  /** Valor na tela: segue o arrasto e volta ao de fora quando ele muda. */
  protected readonly atual = linkedSignal(() => this.valor());
  private readonly faixa = computed(() => this.max() - this.min() || 1);
  private temporizador: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.temporizador));
  }

  protected pct(v: number): number {
    return Math.min(100, Math.max(0, ((v - this.min()) / this.faixa()) * 100));
  }

  protected soltar(v: number): void {
    this.atual.set(v);
    clearTimeout(this.temporizador);
    this.temporizador = setTimeout(() => {
      if (v !== this.valor()) this.mudar.emit(v);
    }, ATRASO_MS);
  }
}
