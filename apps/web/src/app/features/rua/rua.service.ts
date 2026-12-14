import { Injectable, signal } from '@angular/core';
import type { PontoRua } from '../mapa/controlador';

export interface AlvoRua {
  lat: number;
  lon: number;
  /** Nome do estabelecimento ou descrição do ponto. */
  titulo: string | null;
}

/** Estado do Street View aberto (ADR 0011). */
@Injectable({ providedIn: 'root' })
export class RuaService {
  /** Ponto pedido (null = painel fechado). */
  readonly alvo = signal<AlvoRua | null>(null);
  /** Onde a câmera do Street View está agora (anda conforme o usuário navega). */
  readonly posicao = signal<PontoRua | null>(null);
  /** Modo "toque no mapa para ver a rua". */
  readonly escolhendo = signal(false);

  abrir(alvo: AlvoRua): void {
    this.escolhendo.set(false);
    this.posicao.set(null);
    this.alvo.set(alvo);
  }

  fechar(): void {
    this.alvo.set(null);
    this.posicao.set(null);
  }
}

/** Link do Street View no Google Maps (Maps URLs: gratuito, sem chave). */
export function linkStreetViewGoogle(lat: number, lon: number, direcao?: number | null): string {
  const p = new URLSearchParams({ api: '1', map_action: 'pano', viewpoint: `${lat.toFixed(6)},${lon.toFixed(6)}` });
  if (direcao != null) p.set('heading', String(Math.round(direcao)));
  return `https://www.google.com/maps/@?${p.toString()}`;
}
