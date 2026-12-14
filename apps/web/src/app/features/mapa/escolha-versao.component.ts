import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { VersaoService, type Versao } from '../../core/versao.service';

/** Escolha da versão na primeira abertura (ADR 0011). Fica gravada; dá para trocar no menu de camadas. */
@Component({
  selector: 'app-escolha-versao',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="fundo">
      <section class="caixa" role="dialog" aria-modal="true" aria-labelledby="titulo-versao">
        <h2 id="titulo-versao">Como você quer usar o mapa?</h2>
        <p class="sub">Dá para trocar depois, no botão de camadas.</p>
        <div class="opcoes">
          <button type="button" class="opcao" (click)="escolher('gratuita')">
            <strong>Versão gratuita</strong>
            <span>Mapa 2D e 3D com relevo, imagem de satélite e prédios 3D do OpenStreetMap. Fotos de rua do Mapillary e atalho para o Street View do Google.</span>
          </button>
          <button type="button" class="opcao destaque" (click)="escolher('completa')">
            <strong>Versão completa</strong>
            <span>Tudo da gratuita, mais os prédios fotorrealistas do Google em 3D e o Street View do Google navegável dentro do site.</span>
          </button>
        </div>
        <p class="nota">Uso interno: a versão completa usa serviços pagos do Google (Cesium ion e Google Maps).</p>
      </section>
    </div>
  `,
  styles: `
    .fundo { position: fixed; inset: 0; z-index: 100; display: grid; place-items: center; padding: 1rem; background: rgba(15, 23, 42, 0.55); }
    .caixa { width: min(640px, 100%); max-height: 100%; overflow: auto; background: var(--superficie); color: var(--texto); border-radius: 16px; padding: 1.25rem; box-shadow: 0 10px 40px rgba(0,0,0,.45); }
    h2 { margin: 0; font-size: 1.25rem; }
    .sub { margin: 0.25rem 0 1rem; opacity: 0.8; }
    .opcoes { display: grid; grid-template-columns: 1fr 1fr; gap: 0.75rem; }
    @media (max-width: 560px) { .opcoes { grid-template-columns: 1fr; } }
    .opcao {
      display: flex; flex-direction: column; gap: 0.375rem; text-align: left; padding: 1rem; min-height: 44px; cursor: pointer;
      border: 2px solid var(--borda-forte); border-radius: 12px; background: var(--superficie); color: inherit; font: inherit;
    }
    .opcao:hover, .opcao:focus-visible { border-color: var(--primaria); }
    .opcao.destaque { border-color: var(--primaria); }
    .opcao strong { font-size: 1.0625rem; }
    .opcao span { font-size: 0.875rem; line-height: 1.35; }
    .nota { margin: 0.875rem 0 0; font-size: 0.75rem; opacity: 0.7; }
  `,
})
export class EscolhaVersaoComponent {
  private readonly versao = inject(VersaoService);

  protected escolher(v: Versao): void {
    this.versao.escolher(v);
  }
}
