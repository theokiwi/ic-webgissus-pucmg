import type { Cesium, CesiumNS } from './cesium';
import type { Desenhista } from './desenho';
import { TAMANHO_TILE, type FonteVetorial, type Limites } from './vetorial';

/** Um desenho dentro do tile: de qual fonte, como pintar e com que opacidade. */
export interface Parte {
  fonte: FonteVetorial;
  desenhar: Desenhista;
  /** Opacidade da parte inteira (como o `alpha` de uma camada). Padrão: 1. */
  alfa?: number;
  /** Abaixo deste nível a parte não é desenhada (ex.: setores só de perto). */
  nivelMinimoVisivel?: number;
}

export interface OpcoesProvedor {
  /** Desenhadas em ordem, de baixo para cima, no mesmo tile. */
  partes: Parte[];
  /** Área com dados; fora dela o Cesium nem pede tiles. Padrão: união dos limites das fontes. */
  limites?: Limites;
  /** Tile fora de todas as fontes: vazio (padrão) ou pintado por inteiro (máscara). */
  foraDaFonte?: (ctx: CanvasRenderingContext2D) => void;
  credito?: string;
}

function uniao(lims: Limites[]): Limites {
  return {
    oeste: Math.min(...lims.map((l) => l.oeste)),
    sul: Math.min(...lims.map((l) => l.sul)),
    leste: Math.max(...lims.map((l) => l.leste)),
    norte: Math.max(...lims.map((l) => l.norte)),
  };
}

function novoCanvas(lado: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = lado;
  return c;
}

/**
 * ImageryProvider do Cesium que desenha PMTiles vetoriais em canvas (o Cesium não lê MVT).
 * Várias partes vão no mesmo tile: cada camada de imagem a mais é uma textura a mais que o globo mistura
 * em todo pixel (e uma variante de shader a compilar), o que pesa no celular.
 * Implementa só a interface que o ImageryLayer usa; `pickFeatures` fica com a consulta própria do controlador.
 */
export function criarProvedor(C: Cesium, o: OpcoesProvedor): CesiumNS.ImageryProvider {
  const lim = o.limites ?? uniao(o.partes.map((p) => p.fonte.limites));
  const provedor = {
    tilingScheme: new C.WebMercatorTilingScheme(),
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
      const ativas = o.partes.filter(
        (p) => (p.nivelMinimoVisivel === undefined || nivel >= p.nivelMinimoVisivel) && p.fonte.cobre(nivel, x, y),
      );
      if (!ativas.length) {
        if (!o.foraDaFonte) return novoCanvas(1);
        const canvas = novoCanvas(TAMANHO_TILE);
        o.foraDaFonte(canvas.getContext('2d')!);
        return canvas;
      }
      const pecas = await Promise.all(ativas.map((p) => p.fonte.pecas(nivel, x, y)));
      const canvas = novoCanvas(TAMANHO_TILE);
      const ctx = canvas.getContext('2d')!;
      let rascunho: HTMLCanvasElement | null = null;
      ativas.forEach((p, i) => {
        const alfa = p.alfa ?? 1;
        if (alfa >= 1) {
          p.desenhar(ctx, pecas[i], nivel);
          return;
        }
        // Opacidade da parte inteira: desenha à parte e cola com alfa (preenchimento e contorno não somam).
        rascunho ??= novoCanvas(TAMANHO_TILE);
        const r = rascunho.getContext('2d')!;
        r.clearRect(0, 0, TAMANHO_TILE, TAMANHO_TILE);
        p.desenhar(r, pecas[i], nivel);
        ctx.globalAlpha = alfa;
        ctx.drawImage(rascunho, 0, 0);
        ctx.globalAlpha = 1;
      });
      return canvas;
    },
  };
  return provedor as unknown as CesiumNS.ImageryProvider;
}
