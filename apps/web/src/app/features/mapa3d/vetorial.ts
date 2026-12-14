import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import { PMTiles } from 'pmtiles';

/**
 * Leitura dos mesmos PMTiles vetoriais do 2D para desenhar em canvas no 3D (ADR 0011).
 * Sem dependência do Cesium: decodifica MVT, guarda em cache e responde "que feição tem neste ponto".
 */

export const TAMANHO_TILE = 256;

export interface Feicao {
  camada: string;
  /** 1 ponto, 2 linha, 3 polígono (MVT). */
  tipo: number;
  props: Record<string, unknown>;
  /** Anéis/linhas em coordenadas do tile (0..extent). */
  geom: { x: number; y: number }[][];
  extent: number;
}

/** Como levar coordenadas do tile de dados para pixels do canvas do tile pedido. */
export interface Transformacao {
  /** pixels por unidade de extent */
  k: number;
  ox: number;
  oy: number;
}

export interface Peca {
  feicoes: Feicao[];
  t: Transformacao;
}

export interface Limites {
  oeste: number;
  sul: number;
  leste: number;
  norte: number;
}

const MAX_CACHE = 400;
const MAX_FILHOS = 16;

export function tileDoPonto(lon: number, lat: number, z: number): { x: number; y: number; fx: number; fy: number } {
  const n = 2 ** z;
  const xt = ((lon + 180) / 360) * n;
  const r = (lat * Math.PI) / 180;
  const yt = ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n;
  const x = Math.min(n - 1, Math.max(0, Math.floor(xt)));
  const y = Math.min(n - 1, Math.max(0, Math.floor(yt)));
  return { x, y, fx: xt - x, fy: yt - y };
}

export function limitesDoTile(z: number, x: number, y: number): Limites {
  const n = 2 ** z;
  const lon = (i: number) => (i / n) * 360 - 180;
  const lat = (j: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * j) / n))) * 180) / Math.PI;
  return { oeste: lon(x), leste: lon(x + 1), norte: lat(y), sul: lat(y + 1) };
}

function seCruzam(a: Limites, b: Limites): boolean {
  return a.oeste < b.leste && a.leste > b.oeste && a.sul < b.norte && a.norte > b.sul;
}

export class FonteVetorial {
  private readonly cache = new Map<string, Promise<Feicao[]>>();

  private constructor(
    private readonly pm: PMTiles,
    readonly zMin: number,
    readonly zMax: number,
    readonly limites: Limites,
    private readonly camadas: readonly string[] | null,
  ) {}

  /** Abre o arquivo (lê só o cabeçalho). `camadas` null = todas. */
  static async abrir(url: string, camadas: readonly string[] | null = null): Promise<FonteVetorial> {
    const pm = new PMTiles(url);
    const h = await pm.getHeader();
    return new FonteVetorial(pm, h.minZoom, h.maxZoom, { oeste: h.minLon, sul: h.minLat, leste: h.maxLon, norte: h.maxLat }, camadas);
  }

  cobre(z: number, x: number, y: number): boolean {
    return seCruzam(limitesDoTile(z, x, y), this.limites);
  }

  /** Feições de um tile de dados (zMin..zMax), com cache LRU. */
  tile(z: number, x: number, y: number): Promise<Feicao[]> {
    const chave = `${z}/${x}/${y}`;
    const achado = this.cache.get(chave);
    if (achado) {
      this.cache.delete(chave);
      this.cache.set(chave, achado);
      return achado;
    }
    const p = this.pm
      .getZxy(z, x, y)
      .then((r) => (r?.data ? decodificar(r.data, this.camadas) : []))
      .catch((e: unknown) => {
        this.cache.delete(chave);
        throw e;
      });
    this.cache.set(chave, p);
    if (this.cache.size > MAX_CACHE) this.cache.delete(this.cache.keys().next().value!);
    return p;
  }

  /**
   * Peças para desenhar o tile pedido (z/x/y do Cesium, Web Mercator):
   * acima do zMax usa o tile "pai" ampliado; abaixo do zMin junta os filhos reduzidos.
   */
  async pecas(z: number, x: number, y: number): Promise<Peca[]> {
    if (!this.cobre(z, x, y)) return [];
    if (z > this.zMax) {
      const dz = z - this.zMax;
      const px = x >> dz;
      const py = y >> dz;
      const escala = 2 ** dz;
      const feicoes = await this.tile(this.zMax, px, py);
      const ext = feicoes[0]?.extent ?? 4096;
      const k = (TAMANHO_TILE * escala) / ext;
      return [{ feicoes, t: { k, ox: -(x - px * escala) * TAMANHO_TILE, oy: -(y - py * escala) * TAMANHO_TILE } }];
    }
    if (z >= this.zMin) {
      const feicoes = await this.tile(z, x, y);
      return [{ feicoes, t: { k: TAMANHO_TILE / (feicoes[0]?.extent ?? 4096), ox: 0, oy: 0 } }];
    }
    const dz = this.zMin - z;
    const n = 2 ** dz;
    const filhos: { cx: number; cy: number }[] = [];
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        const cx = x * n + i;
        const cy = y * n + j;
        if (this.cobre(this.zMin, cx, cy)) filhos.push({ cx, cy });
      }
    }
    if (filhos.length > MAX_FILHOS) return [];
    const lado = TAMANHO_TILE / n;
    return Promise.all(
      filhos.map(async ({ cx, cy }) => {
        const feicoes = await this.tile(this.zMin, cx, cy);
        const ext = feicoes[0]?.extent ?? 4096;
        return { feicoes, t: { k: lado / ext, ox: (cx - x * n) * lado, oy: (cy - y * n) * lado } };
      }),
    );
  }

  /** Propriedades da feição de polígono da `camada` que contém o ponto (a de cima, se houver várias). */
  async consultar(camada: string, lon: number, lat: number, zPedido: number): Promise<Record<string, unknown> | null> {
    const z = Math.max(this.zMin, Math.min(this.zMax, Math.round(zPedido)));
    const { x, y, fx, fy } = tileDoPonto(lon, lat, z);
    if (!this.cobre(z, x, y)) return null;
    const feicoes = await this.tile(z, x, y);
    for (let i = feicoes.length - 1; i >= 0; i--) {
      const f = feicoes[i];
      if (f.camada !== camada || f.tipo !== 3) continue;
      if (dentro(fx * f.extent, fy * f.extent, f.geom)) return f.props;
    }
    return null;
  }
}

function decodificar(dado: ArrayBuffer, camadas: readonly string[] | null): Feicao[] {
  const vt = new VectorTile(new PbfReader(new Uint8Array(dado)));
  const saida: Feicao[] = [];
  for (const nome of camadas ?? Object.keys(vt.layers)) {
    const c = vt.layers[nome];
    if (!c) continue;
    for (let i = 0; i < c.length; i++) {
      const f = c.feature(i);
      saida.push({ camada: nome, tipo: f.type, props: f.properties, geom: f.loadGeometry(), extent: c.extent });
    }
  }
  return saida;
}

/** Ponto em polígono (par-ímpar sobre todos os anéis: buracos ficam de fora). */
export function dentro(px: number, py: number, aneis: { x: number; y: number }[][]): boolean {
  let d = false;
  for (const a of aneis) {
    for (let i = 0, j = a.length - 1; i < a.length; j = i++) {
      const pi = a[i];
      const pj = a[j];
      if (pi.y > py !== pj.y > py && px < ((pj.x - pi.x) * (py - pi.y)) / (pj.y - pi.y) + pi.x) d = !d;
    }
  }
  return d;
}

/** Traça a feição no contexto (sem pintar). */
export function tracar(ctx: CanvasRenderingContext2D, f: Feicao, t: Transformacao): void {
  for (const anel of f.geom) {
    for (let i = 0; i < anel.length; i++) {
      const px = anel[i].x * t.k + t.ox;
      const py = anel[i].y * t.k + t.oy;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    if (f.tipo === 3) ctx.closePath();
  }
}
