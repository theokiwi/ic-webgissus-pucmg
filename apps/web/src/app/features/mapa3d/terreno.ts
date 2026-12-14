import type { Cesium, CesiumNS } from './cesium';

/**
 * Relevo de reserva, sem token: Terrain Tiles da AWS (formato Terrarium, dados abertos; ~30 m no Brasil).
 * Usado quando o Cesium ion não está configurado (ADR 0011).
 */
const URL_TERRARIUM = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium';
const NIVEL_MAX = 15;
const AMOSTRAS = 65;

const imagens = new Map<string, Promise<ImageData | null>>();

async function tileTerrarium(z: number, x: number, y: number): Promise<ImageData | null> {
  const chave = `${z}/${x}/${y}`;
  let p = imagens.get(chave);
  if (!p) {
    p = fetch(`${URL_TERRARIUM}/${chave}.png`)
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(String(r.status)))))
      .then((b) => createImageBitmap(b))
      .then((img) => {
        const c = new OffscreenCanvas(img.width, img.height);
        const ctx = c.getContext('2d')!;
        ctx.drawImage(img, 0, 0);
        return ctx.getImageData(0, 0, img.width, img.height);
      })
      .catch(() => null);
    imagens.set(chave, p);
    if (imagens.size > 300) imagens.delete(imagens.keys().next().value!);
  }
  return p;
}

function altura(d: ImageData, px: number, py: number): number {
  const x = Math.min(d.width - 1, Math.max(0, Math.round(px)));
  const y = Math.min(d.height - 1, Math.max(0, Math.round(py)));
  const i = (y * d.width + x) * 4;
  return d.data[i] * 256 + d.data[i + 1] + d.data[i + 2] / 256 - 32768;
}

export function criarTerrenoTerrarium(C: Cesium): CesiumNS.TerrainProvider {
  return new C.CustomHeightmapTerrainProvider({
    width: AMOSTRAS,
    height: AMOSTRAS,
    tilingScheme: new C.WebMercatorTilingScheme(),
    credit: 'Relevo: Terrain Tiles (Mapzen/AWS, dados abertos)',
    callback: async (x, y, nivel) => {
      // Acima do nível 15 lê o pedaço correspondente do tile pai.
      const dz = Math.max(0, nivel - NIVEL_MAX);
      const z = nivel - dz;
      const px = x >> dz;
      const py = y >> dz;
      const escala = 2 ** dz;
      const d = await tileTerrarium(z, px, py);
      const saida = new Float32Array(AMOSTRAS * AMOSTRAS);
      if (!d) return saida;
      const lado = d.width / escala;
      const x0 = (x - px * escala) * lado;
      const y0 = (y - py * escala) * lado;
      for (let j = 0; j < AMOSTRAS; j++) {
        for (let i = 0; i < AMOSTRAS; i++) {
          const h = altura(d, x0 + (i / (AMOSTRAS - 1)) * (lado - 1), y0 + (j / (AMOSTRAS - 1)) * (lado - 1));
          saida[j * AMOSTRAS + i] = Math.max(-100, h);
        }
      }
      return saida;
    },
  });
}
