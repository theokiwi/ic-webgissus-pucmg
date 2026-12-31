import { computed, Injectable, signal } from '@angular/core';

/**
 * Versão do aplicativo (ADR 0011). Desde 2026-12-31 o autor decidiu que todos usam a completa:
 * 3D em CesiumJS com os prédios fotorrealistas do Google. O 3D leve (MapLibre) só aparece de reserva,
 * quando o Cesium ion recusa o token ou o Cesium não abre no aparelho.
 */
export type Versao = 'completa';

@Injectable({ providedIn: 'root' })
export class VersaoService {
  readonly versao = signal<Versao>('completa').asReadonly();
  readonly completa = computed(() => this.versao() === 'completa');
}
