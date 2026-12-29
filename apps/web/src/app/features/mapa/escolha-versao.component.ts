import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { EstadoService } from '../../core/estado.service';
import { VersaoService, type Versao } from '../../core/versao.service';

/** Escolha da versão na primeira abertura (ADR 0011). Fica gravada; o botão "Versão" do mapa reabre esta tela. */
@Component({
  selector: 'app-escolha-versao',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(document:keydown.escape)': 'atual() && versao.fecharEscolha()' },
  template: `
    <div class="fundo" (click)="fecharPeloFundo($event)">
      <section class="caixa" role="dialog" aria-modal="true" aria-labelledby="titulo-versao">
        <header>
          <h2 id="titulo-versao">Como você quer usar o mapa?</h2>
          @if (atual()) {
            <button type="button" class="fechar" (click)="versao.fecharEscolha()" aria-label="Fechar">×</button>
          }
        </header>
        <p class="sub">Dá para trocar depois no botão “{{ atual() === 'completa' ? 'Completa' : 'Gratuita' }}”, ao lado do mapa.</p>
        <div class="opcoes">
          <button type="button" class="opcao" [class.atual]="atual() === 'gratuita'" [attr.aria-pressed]="atual() === 'gratuita'" (click)="escolher('gratuita')">
            <strong>Versão gratuita @if (atual() === 'gratuita') {<em>em uso</em>}</strong>
            <span>Mapa 2D e 3D <b>leve</b>, com relevo, imagem de satélite e prédios do OpenStreetMap. Abre rápido, inclusive no celular. Fotos de rua do Mapillary e atalho para o Street View do Google.</span>
          </button>
          <button type="button" class="opcao" [class.atual]="atual() === 'completa'" [attr.aria-pressed]="atual() === 'completa'" (click)="escolher('completa')">
            <strong>Versão completa @if (atual() === 'completa') {<em>em uso</em>}</strong>
            <span>
              O 3D vira um globo com os prédios fotorrealistas do Google. É <b>pesado</b>: pede computador com boa placa de vídeo e internet rápida.
              @if (temStreetViewGoogle()) {
                Street View do Google navegável dentro do site.
              } @else {
                Fotos de rua também pelo Mapillary (o Street View do Google dentro do site ainda não está ativado).
              }
            </span>
          </button>
        </div>
        <p class="nota">Uso interno: os prédios do Google têm uma cota mensal limitada (Cesium ion).</p>
        <a class="sentimentos" routerLink="/sentimentos">Mapa de sentimentos nas redes sociais →</a>
      </section>
    </div>
  `,
  styles: `
    .sentimentos { display: flex; align-items: center; min-height: 44px; color: var(--primaria); font-weight: 600; }
    .fundo { position: fixed; inset: 0; z-index: 100; display: grid; place-items: center; padding: 1rem; background: rgba(15, 23, 42, 0.55); }
    .caixa { width: min(640px, 100%); max-height: 100%; overflow: auto; background: var(--superficie); color: var(--texto); border-radius: 16px; padding: 1.25rem; box-shadow: 0 10px 40px rgba(0,0,0,.45); }
    header { display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; }
    h2 { margin: 0; font-size: 1.25rem; }
    .fechar { min-width: 44px; min-height: 44px; font-size: 1.5rem; border: 0; background: none; color: inherit; cursor: pointer; }
    .sub { margin: 0.25rem 0 1rem; opacity: 0.8; }
    .opcoes { display: grid; grid-template-columns: 1fr 1fr; gap: 0.75rem; }
    @media (max-width: 560px) { .opcoes { grid-template-columns: 1fr; } }
    .opcao {
      display: flex; flex-direction: column; gap: 0.375rem; text-align: left; padding: 1rem; min-height: 44px; cursor: pointer;
      border: 2px solid var(--borda-forte); border-radius: 12px; background: var(--superficie); color: inherit; font: inherit;
    }
    .opcao:hover, .opcao:focus-visible { border-color: var(--primaria); }
    .opcao.atual { border-color: var(--primaria); background: color-mix(in srgb, var(--primaria) 8%, var(--superficie)); }
    .opcao em { font-style: normal; font-size: 0.75rem; font-weight: 600; color: var(--primaria); margin-left: 0.375rem; }
    .opcao strong { font-size: 1.0625rem; }
    .opcao span { font-size: 0.875rem; line-height: 1.35; }
    .nota { margin: 0.875rem 0 0; font-size: 0.75rem; opacity: 0.7; }
  `,
})
export class EscolhaVersaoComponent {
  protected readonly versao = inject(VersaoService);
  private readonly estado = inject(EstadoService);
  protected readonly atual = this.versao.versao;
  protected readonly temStreetViewGoogle = computed(() => Boolean(this.estado.meta.dado()?.mapas?.googleMaps));

  /** Clique fora da caixa fecha, mas só depois da primeira escolha. */
  protected fecharPeloFundo(e: MouseEvent): void {
    if (e.target === e.currentTarget && this.atual()) this.versao.fecharEscolha();
  }

  protected escolher(v: Versao): void {
    this.versao.escolher(v);
  }
}
