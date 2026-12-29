import { isPlatformBrowser } from '@angular/common';
import { computed, DOCUMENT, inject, Injectable, PLATFORM_ID, signal } from '@angular/core';

/**
 * Versão do aplicativo (ADR 0011), escolhida ao abrir o site:
 * - gratuita: 3D leve no próprio MapLibre, com dados abertos, e Street View sempre gratuito (Mapillary + link para o Google);
 * - completa: 3D em CesiumJS com os prédios fotorrealistas do Google e o Street View do Google.
 */
export type Versao = 'gratuita' | 'completa';

const CHAVE = 'webgissus.versao';

export function lerVersao(v: string | null | undefined): Versao | null {
  const s = (v ?? '').trim().toLowerCase();
  if (s === 'gratuita' || s === 'gratuito') return 'gratuita';
  if (s === 'completa' || s === 'completo') return 'completa';
  return null;
}

@Injectable({ providedIn: 'root' })
export class VersaoService {
  private readonly navegador = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly doc = inject(DOCUMENT);

  /** null = antes da inicialização. No SSR fica sempre null. */
  readonly versao = signal<Versao | null>(null);
  readonly completa = computed(() => this.versao() === 'completa');
  /** A tela de escolha foi reaberta (botão "Versão" no mapa). */
  readonly escolhendo = signal(false);

  constructor() {
    if (!this.navegador) return;
    // ?versao=gratuita|completa força a escolha (links internos de teste).
    const daUrl = lerVersao(new URLSearchParams(this.doc.location.search).get('versao'));
    const salva = lerVersao(this.armazenada());
    if (daUrl) this.escolher(daUrl);
    else this.versao.set(salva ?? 'gratuita');
  }

  /** Reabre a tela de escolha para trocar de versão. */
  abrirEscolha(): void {
    this.escolhendo.set(true);
  }

  fecharEscolha(): void {
    this.escolhendo.set(false);
  }

  escolher(v: Versao): void {
    this.versao.set(v);
    this.escolhendo.set(false);
    try {
      localStorage.setItem(CHAVE, v);
    } catch {
      // modo privado sem armazenamento: vale só nesta visita
    }
  }

  private armazenada(): string | null {
    try {
      return localStorage.getItem(CHAVE);
    } catch {
      return null;
    }
  }
}
