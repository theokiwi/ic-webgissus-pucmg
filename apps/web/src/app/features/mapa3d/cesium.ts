import type * as CesiumNS from 'cesium';

/** O namespace do Cesium carregado em tempo de execução (build UMD em /cesium). */
export type Cesium = typeof CesiumNS;
export type { CesiumNS };

declare global {
  interface Window {
    Cesium?: Cesium;
    CESIUM_BASE_URL?: string;
  }
}

const BASE = '/cesium/';
let carregando: Promise<Cesium> | null = null;

/**
 * Injeta o Cesium (≈4 MB + workers) só quando o 3D é aberto. Fica fora do bundle do Angular e do SSR;
 * o TypeScript usa apenas os tipos do pacote `cesium` (ADR 0011).
 */
export function carregarCesium(): Promise<Cesium> {
  if (window.Cesium) return Promise.resolve(window.Cesium);
  carregando ??= new Promise<Cesium>((resolver, rejeitar) => {
    window.CESIUM_BASE_URL = BASE;
    if (!document.querySelector('link[data-cesium]')) {
      const css = document.createElement('link');
      css.rel = 'stylesheet';
      css.href = `${BASE}Widgets/widgets.css`;
      css.dataset['cesium'] = '';
      document.head.append(css);
    }
    const s = document.createElement('script');
    s.src = `${BASE}Cesium.js`;
    s.async = true;
    s.onload = () => (window.Cesium ? resolver(window.Cesium) : rejeitar(new Error('Cesium não carregou')));
    s.onerror = () => {
      carregando = null;
      s.remove();
      rejeitar(new Error('Falha ao baixar o Cesium'));
    };
    document.head.append(s);
  });
  return carregando;
}

/** Celular/tablet: menos detalhe, sem MSAA nem sombras (ADR 0011). */
export function ehMovel(): boolean {
  return matchMedia('(pointer: coarse)').matches || innerWidth < 700;
}
