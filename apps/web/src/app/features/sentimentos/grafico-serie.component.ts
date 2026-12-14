import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import type { ClasseSentimento, SerieSentimentoDTO } from '@webgissus/domain';
import { COR_CLASSE } from './sentimentos-mapa';

/** Ordem de empilhamento, de baixo para cima. */
const CLASSES: readonly { k: ClasseSentimento; rotulo: string }[] = [
  { k: 'negativo', rotulo: 'Negativos' },
  { k: 'neutro', rotulo: 'Neutros' },
  { k: 'positivo', rotulo: 'Positivos' },
];

const L = 320;
const A = 132;
const M = { topo: 8, base: 20, esq: 26, dir: 4 };
const VAO = 2;

interface Segmento {
  k: ClasseSentimento;
  y: number;
  h: number;
  /** O segmento de cima leva as pontas arredondadas. */
  topo: boolean;
}

/** Posts por dia empilhados por sentimento (SVG), com dica ao passar o mouse e tabela equivalente. */
@Component({
  selector: 'app-grafico-serie',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ul class="legenda" aria-label="Legenda do gráfico">
      @for (c of classes; track c.k) {
        <li><span class="sw" [style.background]="cor[c.k]"></span>{{ c.rotulo }}</li>
      }
    </ul>
    <div class="dica" aria-live="polite">
      @if (sobre(); as d) {
        <b>{{ diaBr(d.dia) }}</b>: {{ d.total }} {{ d.total === 1 ? 'post' : 'posts' }} · {{ d.positivo }} positivos,
        {{ d.neutro }} neutros, {{ d.negativo }} negativos
      } @else {
        <span class="muted">Passe o mouse ou toque numa barra para ver o dia.</span>
      }
    </div>
    <svg [attr.viewBox]="'0 0 ' + largura + ' ' + altura" role="img" [attr.aria-label]="resumo()">
      @for (g of grade(); track g.v) {
        <line class="grade" [attr.x1]="m.esq" [attr.x2]="largura - m.dir" [attr.y1]="g.y" [attr.y2]="g.y" />
        <text class="eixo" [attr.x]="m.esq - 4" [attr.y]="g.y + 3" text-anchor="end">{{ g.v }}</text>
      }
      @for (b of barras(); track b.d.dia; let i = $index) {
        @for (s of b.segs; track s.k) {
          <path [attr.d]="caminho(b.x, s, b.w)" [attr.fill]="cor[s.k]" />
        }
        @if (i === 0 || i === barras().length - 1) {
          <text class="eixo" [attr.x]="b.x + b.w / 2" [attr.y]="altura - 6" text-anchor="middle">{{ diaCurto(b.d.dia) }}</text>
        }
        <rect
          class="alvo"
          [attr.x]="b.x - b.folga / 2"
          [attr.y]="m.topo"
          [attr.width]="b.w + b.folga"
          [attr.height]="altura - m.topo - m.base"
          tabindex="0"
          [attr.aria-label]="rotuloDia(b.d)"
          (mouseenter)="sobre.set(b.d)"
          (focus)="sobre.set(b.d)"
          (click)="sobre.set(b.d)"
          (mouseleave)="sobre.set(null)"
          (blur)="sobre.set(null)"
        />
      }
      <line class="base" [attr.x1]="m.esq" [attr.x2]="largura - m.dir" [attr.y1]="altura - m.base" [attr.y2]="altura - m.base" />
    </svg>
    <details>
      <summary>Ver como tabela</summary>
      <table>
        <thead><tr><th scope="col">Dia</th><th scope="col">Total</th><th scope="col">Positivos</th><th scope="col">Neutros</th><th scope="col">Negativos</th></tr></thead>
        <tbody>
          @for (d of serie(); track d.dia) {
            <tr><th scope="row">{{ diaBr(d.dia) }}</th><td>{{ d.total }}</td><td>{{ d.positivo }}</td><td>{{ d.neutro }}</td><td>{{ d.negativo }}</td></tr>
          }
        </tbody>
      </table>
    </details>
  `,
  styles: `
    :host { display: block; }
    .legenda { list-style: none; margin: 0 0 0.25rem; padding: 0; display: flex; gap: 0.875rem; flex-wrap: wrap; font-size: 0.8125rem; }
    .legenda li { display: inline-flex; align-items: center; gap: 0.375rem; }
    .legenda .sw { border: 0; border-radius: 3px; }
    .dica { font-size: 0.8125rem; min-height: 2.5em; }
    svg { display: block; width: 100%; height: auto; overflow: visible; }
    .grade { stroke: #e6e8eb; stroke-width: 1; }
    .base { stroke: #8c959f; stroke-width: 1; }
    .eixo { font-size: 9px; fill: var(--texto-suave); }
    .alvo { fill: transparent; cursor: pointer; outline: none; }
    .alvo:hover, .alvo:focus-visible { fill: rgba(31, 35, 40, 0.06); }
    details { margin-top: 0.25rem; font-size: 0.8125rem; }
    summary { cursor: pointer; color: var(--primaria); min-height: 32px; display: flex; align-items: center; }
    table { border-collapse: collapse; width: 100%; }
    th, td { padding: 0.25rem 0.375rem; border-bottom: 1px solid var(--borda); text-align: right; }
    th[scope='row'], thead th:first-child { text-align: left; }
  `,
})
export class GraficoSerieComponent {
  readonly serie = input.required<readonly SerieSentimentoDTO[]>();

  protected readonly classes = CLASSES;
  protected readonly cor = COR_CLASSE;
  protected readonly largura = L;
  protected readonly altura = A;
  protected readonly m = M;
  protected readonly sobre = signal<SerieSentimentoDTO | null>(null);

  /** Topo do eixo: o máximo arredondado para cima num passo legível. */
  private readonly maximo = computed(() => {
    const max = Math.max(1, ...this.serie().map((d) => d.total));
    const passo = max <= 5 ? 1 : max <= 20 ? 5 : 10 ** Math.floor(Math.log10(max));
    return Math.ceil(max / passo) * passo;
  });

  private y(v: number): number {
    return A - M.base - (v / this.maximo()) * (A - M.topo - M.base);
  }

  protected readonly grade = computed(() => {
    const max = this.maximo();
    return [0, max / 2, max].filter((v) => Number.isInteger(v)).map((v) => ({ v, y: this.y(v) }));
  });

  protected readonly barras = computed(() => {
    const dias = this.serie();
    const passo = (L - M.esq - M.dir) / Math.max(dias.length, 1);
    const w = Math.min(28, passo * 0.62);
    return dias.map((d, i) => {
      const x = M.esq + i * passo + (passo - w) / 2;
      const presentes = CLASSES.filter((c) => d[c.k] > 0);
      let acumulado = 0;
      const segs: Segmento[] = presentes.map((c, j) => {
        const y0 = this.y(acumulado);
        acumulado += d[c.k];
        const y1 = this.y(acumulado);
        // Vão de 2 px entre segmentos (tirado de cima de cada um, menos do último).
        const vao = j < presentes.length - 1 ? VAO : 0;
        return { k: c.k, y: y1 + vao, h: Math.max(0, y0 - y1 - vao), topo: j === presentes.length - 1 };
      });
      return { d, x, w, folga: passo - w, segs };
    });
  });

  protected readonly resumo = computed(() => {
    const s = this.serie();
    const total = s.reduce((a, d) => a + d.total, 0);
    return `Posts por dia nos últimos ${s.length} dias: ${total} no total.`;
  });

  /** Retângulo; o de cima com cantos de 4 px arredondados (ou menos, se a barra for baixa). */
  protected caminho(x: number, s: Segmento, w: number): string {
    if (!s.topo) return `M${x},${s.y}h${w}v${s.h}h${-w}z`;
    const r = Math.min(4, s.h, w / 2);
    return `M${x},${s.y + s.h}v${-(s.h - r)}q0,${-r} ${r},${-r}h${w - 2 * r}q${r},0 ${r},${r}v${s.h - r}z`;
  }

  protected diaBr(iso: string): string {
    const [a, m, d] = iso.split('-');
    return `${d}/${m}/${a}`;
  }

  protected diaCurto(iso: string): string {
    const [, m, d] = iso.split('-');
    return `${d}/${m}`;
  }

  protected rotuloDia(d: SerieSentimentoDTO): string {
    return `${this.diaBr(d.dia)}: ${d.total} posts, ${d.positivo} positivos, ${d.neutro} neutros, ${d.negativo} negativos`;
  }
}
