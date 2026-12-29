/** Altura (m) num ponto do tile, ou `undefined` se ele não cobre o ponto. */
export type Amostra = (lon: number, lat: number) => number | undefined;

export interface TileRelevo {
  nivel: number;
  x: number;
  y: number;
}

/** Tile de ~5 km: comparado com o chão do Google em Belo Horizonte, fica a poucos metros dele (ADR 0011). */
const NIVEL_MAX = 12;
const NIVEL_MIN = 5;
/** Por pedido: pontos espalhados pelo estado usam um nível mais grosso em vez de baixar milhares de tiles. */
const MAX_TILES_PEDIDO = 30;
const MAX_TILES_GUARDADOS = 400;

/** Tile que contém o ponto, na grade geográfica do Cesium (dois tiles no nível 0, `y` a partir do norte). */
export function tileDoPonto(lon: number, lat: number, nivel: number): TileRelevo {
  const linhas = 2 ** nivel;
  const limitar = (v: number, n: number) => Math.min(Math.max(Math.floor(v), 0), n - 1);
  return { nivel, x: limitar(((lon + 180) / 180) * linhas, linhas * 2), y: limitar(((90 - lat) / 180) * linhas, linhas) };
}

const chave = (t: TileRelevo): string => `${t.nivel}/${t.x}/${t.y}`;

/** Tiles que cobrem os pontos, no nível mais fino que caiba em `maximo`. */
export function tilesDosPontos(pontos: readonly (readonly [number, number])[], maximo = MAX_TILES_PEDIDO): TileRelevo[] {
  for (let nivel = NIVEL_MAX; ; nivel--) {
    const tiles = new Map<string, TileRelevo>();
    for (const [lon, lat] of pontos) {
      const t = tileDoPonto(lon, lat, nivel);
      tiles.set(chave(t), t);
    }
    if (tiles.size <= maximo || nivel === NIVEL_MIN) return [...tiles.values()];
  }
}

/**
 * Alturas do relevo guardadas na memória. Perguntar a altura à cena do Cesium com os prédios do Google na tela
 * lê a placa de vídeo de volta e trava o quadro; aqui a conta é feita direto nos tiles do relevo.
 */
export class AlturasRelevo {
  private readonly tiles = new Map<string, Amostra>();
  private readonly pedidos = new Map<string, Promise<boolean>>();

  constructor(private readonly baixar: (t: TileRelevo) => Promise<Amostra>) {}

  /** Altura sem exagero, do tile mais fino já baixado; `null` se nenhum cobre o ponto. */
  em(lon: number, lat: number): number | null {
    for (let nivel = NIVEL_MAX; nivel >= NIVEL_MIN; nivel--) {
      const h = this.tiles.get(chave(tileDoPonto(lon, lat, nivel)))?.(lon, lat);
      if (h !== undefined) return h;
    }
    return null;
  }

  /** Baixa o que falta para os pontos. Resolve `true` se alguma altura nova chegou. */
  async garantir(pontos: readonly (readonly [number, number])[]): Promise<boolean> {
    const novos = await Promise.all(tilesDosPontos(pontos).filter((t) => !this.tiles.has(chave(t))).map((t) => this.pedir(t)));
    return novos.some(Boolean);
  }

  private pedir(t: TileRelevo): Promise<boolean> {
    const k = chave(t);
    let p = this.pedidos.get(k);
    if (!p) {
      p = this.baixar(t).then(
        (amostra) => {
          this.pedidos.delete(k);
          this.tiles.set(k, amostra);
          if (this.tiles.size > MAX_TILES_GUARDADOS) this.tiles.delete(this.tiles.keys().next().value!);
          return true;
        },
        // O pedido com falha fica guardado: a câmera pergunta a cada movimento e repetiria o erro sem parar.
        () => false,
      );
      this.pedidos.set(k, p);
    }
    return p;
  }
}
