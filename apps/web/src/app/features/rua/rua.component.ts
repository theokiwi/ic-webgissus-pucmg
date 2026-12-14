import { ChangeDetectionStrategy, Component, computed, DestroyRef, effect, ElementRef, inject, signal, untracked, viewChild } from '@angular/core';
import { EstadoService } from '../../core/estado.service';
import { VersaoService } from '../../core/versao.service';
import { abrirGoogleStreetView, type SessaoRua } from './google-street-view';
import { abrirMapillary, imagemProxima } from './mapillary';
import { linkStreetViewGoogle, RuaService, type AlvoRua } from './rua.service';

type Situacao =
  | { tipo: 'carregando' }
  | { tipo: 'google' }
  | { tipo: 'mapillary'; capturadaEm: Date | null; distanciaM: number }
  | { tipo: 'sem-imagem'; motivo: string };

/**
 * Painel do Street View (ADR 0011).
 * Completa (com chave do Google): Street View do Google navegável. Gratuita: Mapillary, se houver imagem
 * perto, e sempre o link para abrir o Street View no Google Maps (gratuito, sem chave).
 */
@Component({
  selector: 'app-rua',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (rua.alvo(); as a) {
      <section class="painel" role="dialog" aria-modal="false" aria-labelledby="titulo-rua">
        <header>
          <div class="titulos">
            <h2 id="titulo-rua">Ver a rua</h2>
            @if (a.titulo) {
              <p>{{ a.titulo }}</p>
            }
          </div>
          <button type="button" class="fechar" (click)="rua.fechar()" aria-label="Fechar a visão da rua">×</button>
        </header>
        <div class="vista">
          <div class="alvo" #alvo></div>
          @switch (situacao().tipo) {
            @case ('carregando') {
              <p class="estado" role="status"><span class="giro" aria-hidden="true"></span> Procurando imagens da rua…</p>
            }
            @case ('sem-imagem') {
              <p class="estado" role="status">{{ motivo() }}</p>
            }
          }
        </div>
        <footer>
          <span class="fonte">{{ fonte() }}</span>
          <a class="btn sec" [href]="linkGoogle()" target="_blank" rel="noopener">Abrir no Google Street View</a>
        </footer>
      </section>
    }
  `,
  styles: `
    .painel {
      position: absolute; z-index: 30; right: 12px; bottom: 12px; width: min(720px, calc(100vw - 24px)); height: min(520px, 70dvh);
      display: flex; flex-direction: column; background: var(--superficie); color: var(--texto);
      border-radius: 14px; box-shadow: 0 6px 28px rgba(0,0,0,.4); overflow: hidden;
    }
    @media (max-width: 900px) { .painel { inset: 0; width: auto; height: auto; border-radius: 0; } }
    header { display: flex; align-items: center; gap: 0.5rem; padding: 0.5rem 0.75rem; border-bottom: 1px solid var(--borda); }
    .titulos { flex: 1; min-width: 0; }
    h2 { margin: 0; font-size: 1rem; }
    header p { margin: 0; font-size: 0.8125rem; color: var(--texto-suave, inherit); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .fechar { min-width: 40px; min-height: 40px; font-size: 1.5rem; background: none; border: 0; color: inherit; cursor: pointer; }
    .vista { position: relative; flex: 1; background: #111; }
    .alvo { position: absolute; inset: 0; }
    .estado { position: absolute; inset: 0; margin: 0; display: flex; align-items: center; justify-content: center; gap: 0.5rem; padding: 1.5rem; text-align: center; color: #eee; }
    .giro { width: 16px; height: 16px; border: 3px solid #666; border-top-color: #fff; border-radius: 50%; animation: gira 0.8s linear infinite; }
    @keyframes gira { to { transform: rotate(360deg); } }
    footer { display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; flex-wrap: wrap; padding: 0.5rem 0.75rem; border-top: 1px solid var(--borda); font-size: 0.8125rem; }
    .fonte { opacity: 0.8; }
  `,
})
export class RuaComponent {
  protected readonly rua = inject(RuaService);
  private readonly versao = inject(VersaoService);
  private readonly estado = inject(EstadoService);
  private readonly alvoEl = viewChild<ElementRef<HTMLElement>>('alvo');

  protected readonly situacao = signal<Situacao>({ tipo: 'carregando' });
  private sessao: SessaoRua | null = null;
  private pedido = 0;

  private readonly tokens = computed(() => this.estado.meta.dado()?.mapas ?? null);

  protected readonly linkGoogle = computed(() => {
    const p = this.rua.posicao() ?? this.rua.alvo();
    return p ? linkStreetViewGoogle(p.lat, p.lon, 'direcao' in p ? p.direcao : null) : '#';
  });

  protected readonly motivo = computed(() => {
    const s = this.situacao();
    return s.tipo === 'sem-imagem' ? s.motivo : '';
  });

  protected readonly fonte = computed(() => {
    const s = this.situacao();
    if (s.tipo === 'google') return 'Imagens: Google Street View';
    if (s.tipo === 'mapillary') {
      const data = s.capturadaEm ? ` · foto de ${s.capturadaEm.toLocaleDateString('pt-BR', { month: 'short', year: 'numeric' })}` : '';
      return `Imagens: Mapillary (a ${Math.round(s.distanciaM)} m)${data}`;
    }
    return '';
  });

  constructor() {
    effect(() => {
      const alvo = this.rua.alvo();
      const el = this.alvoEl()?.nativeElement;
      untracked(() => {
        this.encerrar();
        if (alvo && el) void this.abrir(alvo, el);
      });
    });
    inject(DestroyRef).onDestroy(() => this.encerrar());
  }

  private encerrar(): void {
    this.pedido++;
    this.sessao?.fechar();
    this.sessao = null;
    const el = this.alvoEl()?.nativeElement;
    el?.replaceChildren();
  }

  private async abrir(alvo: AlvoRua, el: HTMLElement): Promise<void> {
    const pedido = ++this.pedido;
    const ainda = () => pedido === this.pedido;
    this.situacao.set({ tipo: 'carregando' });
    const tokens = this.tokens();
    const mover = (p: { lat: number; lon: number; direcao?: number | null }) => ainda() && this.rua.posicao.set(p);
    try {
      if (this.versao.completa() && tokens?.googleMaps) {
        const s = await abrirGoogleStreetView(el, tokens.googleMaps, alvo, mover);
        if (!ainda()) return s?.fechar();
        if (s) {
          this.sessao = s;
          this.situacao.set({ tipo: 'google' });
          return;
        }
        this.situacao.set({ tipo: 'sem-imagem', motivo: 'O Google não tem Street View a até 100 m deste ponto.' });
        return;
      }
      if (tokens?.mapillary) {
        const img = await imagemProxima(tokens.mapillary, alvo);
        if (!ainda()) return;
        if (img) {
          const s = await abrirMapillary(el, tokens.mapillary, img, mover);
          if (!ainda()) return s.fechar();
          this.sessao = s;
          this.situacao.set({ tipo: 'mapillary', capturadaEm: img.capturadaEm, distanciaM: img.distanciaM });
          return;
        }
        this.situacao.set({
          tipo: 'sem-imagem',
          motivo: 'Não há fotos do Mapillary perto deste ponto. Tente o Street View do Google pelo link abaixo.',
        });
        return;
      }
      this.situacao.set({
        tipo: 'sem-imagem',
        motivo: this.versao.completa()
          ? 'A chave do Google Maps não está configurada neste servidor. Use o link abaixo.'
          : 'As fotos de rua gratuitas (Mapillary) não estão configuradas neste servidor. Use o link abaixo.',
      });
    } catch {
      if (ainda()) this.situacao.set({ tipo: 'sem-imagem', motivo: 'Não foi possível carregar as imagens da rua agora. Use o link abaixo.' });
    }
  }
}
