import type { Cesium, CesiumNS } from './cesium';
import type { Desenhista } from './desenho';
import { TAMANHO_TILE, type FonteVetorial, type Limites } from './vetorial';

export interface OpcoesProvedor {
  fonte: FonteVetorial;
  desenhar: Desenhista;
  /** Área com dados; fora dela o Cesium nem pede tiles. Padrão: limites da fonte. */
  limites?: Limites;
  /** Abaixo deste nível o tile sai vazio (ex.: setores só de perto). */
  nivelMinimoVisivel?: number;
  /** Tile fora da fonte: vazio (padrão) ou pintado por inteiro (máscara). */
  foraDaFonte?: (ctx: CanvasRenderingContext2D) => void;
  credito?: string;
}

/**
 * ImageryProvider do Cesium que desenha PMTiles vetoriais em canvas (o Cesium não lê MVT).
 * Implementa só a interface que o ImageryLayer usa; `pickFeatures` fica com a consulta própria do controlador.
 */
export function criarProvedor(C: Cesium, o: OpcoesProvedor): CesiumNS.ImageryProvider {
  const lim = o.limites ?? o.fonte.limites;
  const tilingScheme = new C.WebMercatorTilingScheme();
  const vazio = () => {
    const c = document.createElement('canvas');
    c.width = c.height = 1;
    return c;
  };
  const provedor = {
    tilingScheme,
    rectangle: C.Rectangle.fromDegrees(lim.oeste, lim.sul, lim.leste, lim.norte),
    tileWidth: TAMANHO_TILE,
    tileHeight: TAMANHO_TILE,
    minimumLevel: 0,
    maximumLevel: 20,
    tileDiscardPolicy: undefined,
    errorEvent: new C.Event(),
    credit: o.credito ? new C.Credit(o.credito) : undefined,
    proxy: undefined,
    hasAlphaChannel: true,
    getTileCredits: () => [],
    pickFeatures: () => undefined,
    requestImage: async (x: number, y: number, nivel: number): Promise<HTMLCanvasElement> => {
      if (o.nivelMinimoVisivel !== undefined && nivel < o.nivelMinimoVisivel) return vazio();
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = TAMANHO_TILE;
      const ctx = canvas.getContext('2d')!;
      if (!o.fonte.cobre(nivel, x, y)) {
        if (!o.foraDaFonte) return vazio();
        o.foraDaFonte(ctx);
        return canvas;
      }
      const pecas = await o.fonte.pecas(nivel, x, y);
      o.desenhar(ctx, pecas, nivel);
      return canvas;
    },
  };
  return provedor as unknown as CesiumNS.ImageryProvider;
}
