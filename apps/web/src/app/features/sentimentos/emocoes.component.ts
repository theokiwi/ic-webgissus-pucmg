import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { EIXOS_HOURGLASS, ROTULO_POLO, type PoloEmocao } from '@webgissus/domain';
import { COR_CLASSE } from './sentimentos-mapa';

/**
 * Oito emoções em quatro eixos do Hourglass (P5): em cada linha, o polo negativo cresce para a
 * esquerda e o positivo para a direita, a partir do centro. Os números ficam sempre escritos.
 */
@Component({
  selector: 'app-emocoes',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (total() === 0) {
      <p class="muted">Nenhuma emoção identificada nos posts filtrados.</p>
    } @else {
      <ul class="eixos">
        @for (e of linhas(); track e.eixo) {
          <li [attr.aria-label]="e.rotuloNeg + ': ' + e.neg + ' posts; ' + e.rotuloPos + ': ' + e.pos + ' posts'">
            <span class="polo neg">{{ e.rotuloNeg }} <b>{{ e.neg }}</b></span>
            <span class="trilho" aria-hidden="true">
              <span class="metade esq"><span class="barra" [style.width.%]="e.pNeg" [style.background]="corNeg"></span></span>
              <span class="metade dir"><span class="barra" [style.width.%]="e.pPos" [style.background]="corPos"></span></span>
            </span>
            <span class="polo pos"><b>{{ e.pos }}</b> {{ e.rotuloPos }}</span>
          </li>
        }
      </ul>
    }
  `,
  styles: `
    :host { display: block; }
    .eixos { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.5rem; }
    li { display: grid; grid-template-columns: 6.5rem 1fr 6.5rem; align-items: center; gap: 0.5rem; font-size: 0.8125rem; }
    .polo.neg { text-align: right; }
    .trilho { display: grid; grid-template-columns: 1fr 1fr; gap: 2px; height: 12px; }
    .metade { display: flex; background: #f1f3f5; }
    .metade.esq { justify-content: flex-end; border-radius: 4px 0 0 4px; }
    .metade.dir { border-radius: 0 4px 4px 0; }
    .barra { display: block; height: 100%; }
    .esq .barra { border-radius: 4px 0 0 4px; }
    .dir .barra { border-radius: 0 4px 4px 0; }
  `,
})
export class EmocoesComponent {
  readonly contagem = input.required<Record<PoloEmocao, number>>();

  protected readonly corNeg = COR_CLASSE.negativo;
  protected readonly corPos = COR_CLASSE.positivo;

  protected readonly total = computed(() => Object.values(this.contagem()).reduce((a, b) => a + b, 0));

  protected readonly linhas = computed(() => {
    const c = this.contagem();
    const max = Math.max(1, ...Object.values(c));
    return EIXOS_HOURGLASS.map((e) => ({
      eixo: e.eixo,
      rotuloNeg: ROTULO_POLO[e.negativo],
      rotuloPos: ROTULO_POLO[e.positivo],
      neg: c[e.negativo],
      pos: c[e.positivo],
      pNeg: (c[e.negativo] / max) * 100,
      pPos: (c[e.positivo] / max) * 100,
    }));
  });
}
