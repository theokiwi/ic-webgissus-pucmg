import { ChangeDetectionStrategy, Component, inject, input, output } from '@angular/core';
import { Router } from '@angular/router';

export type ItemBarra = 'buscar' | 'perto' | 'dados' | 'sentimentos' | 'sobre';

const ITENS: readonly { id: ItemBarra; rotulo: string; curto: string; href: string; icone: string }[] = [
  { id: 'buscar', rotulo: 'Buscar unidade', curto: 'Buscar', href: '/', icone: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14Zm5 12 4.5 4.5' },
  { id: 'perto', rotulo: 'Perto de mim', curto: 'Perto', href: '/perto', icone: 'M12 21s7-7.2 7-12a7 7 0 1 0-14 0c0 4.8 7 12 7 12Zm0-9.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z' },
  { id: 'dados', rotulo: 'Dados de MG', curto: 'Dados', href: '/?painel=dados', icone: 'M4 20h16M7 16v-5M12 16V5M17 16v-8' },
  { id: 'sentimentos', rotulo: 'Sentimentos', curto: 'Sentimentos', href: '/sentimentos', icone: 'M4 5h16v11H10l-4 4v-4H4ZM8 9.5h8M8 12.5h5' },
];

/** Barra flutuante do site: marca, seções e página "Sobre". A mesma no mapa, nos sentimentos e nas páginas de texto. */
@Component({
  selector: 'app-barra',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <a class="hud marca" href="/" (click)="ir($event, 'buscar', '/')">
      <svg width="28" height="28" viewBox="0 0 32 32" aria-hidden="true">
        <rect width="32" height="32" rx="10" fill="#7ff0d3" />
        <path d="M16 27C10 21 4.5 16.8 4.5 11.6 4.5 7.9 7.3 5.4 10.4 5.4 12.8 5.4 14.9 6.7 16 8.8 17.1 6.7 19.2 5.4 21.6 5.4 24.7 5.4 27.5 7.9 27.5 11.6 27.5 16.8 22 21 16 27Z" fill="#0d2034" />
        <path d="M16 9.8v9.4M11.3 14.5h9.4" stroke="#7ff0d3" stroke-width="3" />
      </svg>
      Saúde MG
    </a>
    <nav class="hud secoes" aria-label="Seções">
      @for (i of itens; track i.id) {
        <a [href]="i.href" [class.ativo]="ativo() === i.id" [attr.aria-current]="ativo() === i.id ? 'page' : null" (click)="ir($event, i.id, i.href)">
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
            <path [attr.d]="i.icone" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
          <span class="longo">{{ i.rotulo }}</span><span class="curto" aria-hidden="true">{{ i.curto }}</span>
        </a>
      }
    </nav>
    <a class="hud sobre" href="/sobre" [class.ativo]="ativo() === 'sobre'" [attr.aria-current]="ativo() === 'sobre' ? 'page' : null" (click)="ir($event, 'sobre', '/sobre')">Sobre</a>
  `,
  styles: `
    :host {
      position: absolute; z-index: 9; top: 12px; left: 12px; right: 12px; display: grid; grid-template-columns: 1fr auto 1fr;
      align-items: center; gap: 12px; pointer-events: none;
    }
    .hud { pointer-events: auto; }
    a { text-decoration: none; font-weight: 600; font-size: 0.9375rem; }
    .marca { justify-self: start; display: flex; align-items: center; gap: 10px; min-height: 52px; padding: 0 16px 0 12px; font-weight: 700; white-space: nowrap; }
    .marca, .sobre { color: var(--hud-texto); }
    .secoes a { color: inherit; }
    .secoes { display: flex; gap: 4px; padding: 4px; }
    .secoes a { display: flex; align-items: center; gap: 8px; min-height: 44px; padding: 0 16px; border-radius: 12px; white-space: nowrap; }
    .secoes a:hover, .sobre:hover { background: var(--hud-realce); }
    .secoes a.ativo { background: var(--menta); color: var(--menta-texto); }
    .sobre { justify-self: end; display: flex; align-items: center; min-height: 52px; padding: 0 20px; }
    .sobre.ativo { color: var(--menta); }
    .curto { display: none; }
    @media (max-width: 1100px) { .secoes a { padding: 0 12px; } .secoes svg { display: none; } }
    @media (max-width: 900px) {
      :host { top: 8px; left: 8px; right: 8px; display: block; }
      .marca, .sobre { display: none; }
      .secoes a { flex: 1 1 0; min-width: 0; flex-direction: column; justify-content: center; gap: 2px; padding: 4px 2px; min-height: 48px; font-size: 0.6875rem; }
      .secoes svg { display: block; }
      .longo { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
      .curto { display: inline; }
    }
    @media (max-width: 900px) and (max-height: 500px) { .secoes a { flex-direction: row; min-height: 40px; gap: 6px; } }
  `,
})
export class BarraComponent {
  readonly ativo = input<ItemBarra | null>(null);
  /** No mapa, as seções trocam o painel sem sair da tela: a barra só avisa (`escolher`). */
  readonly noMapa = input(false);
  readonly escolher = output<ItemBarra>();

  protected readonly itens = ITENS;
  private readonly router = inject(Router);

  protected ir(e: MouseEvent, id: ItemBarra, href: string): void {
    // Ctrl/⌘/Shift + clique continua abrindo em outra aba.
    if (e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    if (this.noMapa() && (id === 'buscar' || id === 'perto' || id === 'dados')) this.escolher.emit(id);
    else void this.router.navigateByUrl(href);
  }
}
