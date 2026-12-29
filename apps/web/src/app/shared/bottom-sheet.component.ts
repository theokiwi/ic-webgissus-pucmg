import { ChangeDetectionStrategy, Component, ElementRef, inject, input, model, signal } from '@angular/core';

export type TamanhoFolha = 'recolhido' | 'meio' | 'cheio';

const FRACAO: Record<TamanhoFolha, number> = { recolhido: 0, meio: 0.45, cheio: 0.88 };
const ALTURA_RECOLHIDA_PX = 96;
/** Espaço da barra flutuante no celular (--topo em styles.scss). */
const TOPO_PX = 72;
const CICLO: TamanhoFolha[] = ['recolhido', 'meio', 'cheio'];

/**
 * Painel flutuante no desktop; no celular (≤ 900 px) vira uma folha inferior
 * que se arrasta pela alça ou alterna por toque/teclado.
 */
@Component({
  selector: 'app-bottom-sheet',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section
      class="folha"
      [class.direita]="lado() === 'direita'"
      [class.arrastando]="altura() !== null"
      [attr.data-tamanho]="tamanho()"
      [style.height.px]="altura()"
      [attr.aria-label]="rotulo()"
    >
      <button
        type="button"
        class="alca"
        [attr.aria-expanded]="tamanho() !== 'recolhido'"
        [attr.aria-label]="'Painel ' + rotulo() + ': arraste ou toque para expandir e recolher'"
        (pointerdown)="comecar($event)"
        (pointermove)="mover($event)"
        (pointerup)="soltar($event)"
        (pointercancel)="soltar($event)"
        (keydown.enter)="alternar()"
        (keydown.space)="alternar(); $event.preventDefault()"
      >
        <span aria-hidden="true"></span>
      </button>
      <div class="conteudo"><ng-content /></div>
    </section>
  `,
  styles: `
    :host { display: contents; }
    .folha {
      position: absolute; z-index: 5; top: var(--topo); left: 12px; width: 380px;
      max-height: calc(100% - var(--topo) - 12px); display: flex; flex-direction: column;
      background: var(--superficie); color: var(--texto); border-radius: 18px;
      box-shadow: 0 6px 26px rgba(13, 41, 76, 0.17);
    }
    .folha.direita { left: auto; right: 12px; width: 360px; }
    .conteudo { overflow-y: auto; padding: 1.25rem; overflow-wrap: anywhere; min-height: 0; overscroll-behavior: contain; }
    .alca { display: none; }
    @media (max-width: 900px) {
      .folha, .folha.direita {
        top: auto; left: 0; right: 0; bottom: 0; width: auto; max-height: 100%;
        border-radius: 16px 16px 0 0; transition: height 0.2s ease;
      }
      .conteudo {
        padding: 0 clamp(12px, 4vw, 24px) calc(16px + env(safe-area-inset-bottom));
        scroll-padding-block: 12px;
      }
      .folha { z-index: 7; }
      .folha.arrastando { transition: none; }
      .folha[data-tamanho='recolhido'] { height: ${ALTURA_RECOLHIDA_PX}px; }
      .folha[data-tamanho='meio'] { height: 45%; }
      .folha[data-tamanho='cheio'] { height: min(88%, 100% - ${TOPO_PX}px); }
      .alca {
        display: flex; align-items: center; justify-content: center; width: 100%;
        min-height: 44px; border: 0; background: transparent; cursor: grab; touch-action: none;
      }
      .alca span { width: 44px; height: 5px; border-radius: 3px; background: var(--borda-forte); }
    }
  `,
})
export class BottomSheetComponent {
  readonly tamanho = model<TamanhoFolha>('meio');
  readonly lado = input<'esquerda' | 'direita'>('esquerda');
  readonly rotulo = input<string>('do mapa');

  protected readonly altura = signal<number | null>(null);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private inicio: { y: number; altura: number; moveu: boolean } | null = null;

  private alturaContainer(): number {
    return this.host.nativeElement.parentElement?.clientHeight ?? window.innerHeight;
  }

  private alturaDe(t: TamanhoFolha): number {
    const total = this.alturaContainer();
    return t === 'recolhido' ? ALTURA_RECOLHIDA_PX : Math.min(FRACAO[t] * total, total - TOPO_PX);
  }

  protected comecar(e: PointerEvent): void {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    this.inicio = { y: e.clientY, altura: this.alturaDe(this.tamanho()), moveu: false };
  }

  protected mover(e: PointerEvent): void {
    if (!this.inicio) return;
    const dy = e.clientY - this.inicio.y;
    if (Math.abs(dy) > 5) this.inicio.moveu = true;
    if (!this.inicio.moveu) return;
    const max = this.alturaDe('cheio');
    this.altura.set(Math.min(max, Math.max(ALTURA_RECOLHIDA_PX, this.inicio.altura - dy)));
  }

  protected soltar(_e: PointerEvent): void {
    const ini = this.inicio;
    const alt = this.altura();
    this.inicio = null;
    this.altura.set(null);
    if (!ini) return;
    if (!ini.moveu || alt === null) return this.alternar();
    // Encaixa no tamanho mais próximo.
    const melhor = CICLO.reduce((a, b) => (Math.abs(this.alturaDe(b) - alt) < Math.abs(this.alturaDe(a) - alt) ? b : a));
    this.tamanho.set(melhor);
  }

  protected alternar(): void {
    this.tamanho.set(CICLO[(CICLO.indexOf(this.tamanho()) + 1) % CICLO.length]);
  }
}
