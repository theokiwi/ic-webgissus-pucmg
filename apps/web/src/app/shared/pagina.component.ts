import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { AVISO_INDEPENDENCIA } from './aviso-independencia';
import { BarraComponent } from './barra.component';

/** Moldura das páginas editoriais (/sobre, /privacidade): cabeçalho, conteúdo principal e rodapé. */
@Component({
  selector: 'app-pagina',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, BarraComponent],
  template: `
    <app-barra [ativo]="secao()" />
    <main id="principal" tabindex="-1">
      <ng-content />
    </main>
    <footer class="rodape">
      <p><b>{{ aviso }}</b></p>
      <p>
        Projeto de Iniciação Científica (FAPEMIG) · Dados abertos do CNES/DATASUS e do IBGE · © colaboradores do
        OpenStreetMap
      </p>
      <p><a routerLink="/">Voltar ao mapa</a> · <a routerLink="/sobre">Sobre</a> · <a routerLink="/privacidade">Privacidade</a></p>
    </footer>
  `,
  styles: `
    :host { display: flow-root; min-height: 100dvh; background: #f6f8fb; color: var(--texto); }
    app-barra { position: sticky; top: 12px; margin: 12px; }
    main { display: block; outline: none; }
    .rodape { max-width: 1040px; margin: 0 auto; padding: 1.5rem 1rem 2rem; text-align: center; font-size: 0.8125rem; color: var(--texto-suave); }
    .rodape p { margin: 0.25rem 0; }
    .rodape a { color: var(--primaria); }
  `,
})
export class PaginaComponent {
  protected readonly aviso = AVISO_INDEPENDENCIA;
  protected readonly secao = signal(inject(Router).url.startsWith('/sobre') ? ('sobre' as const) : null);
}
