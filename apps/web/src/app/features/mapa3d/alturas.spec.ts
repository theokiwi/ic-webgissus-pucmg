import { describe, expect, it, vi } from 'vitest';
import { AlturasRelevo, tileDoPonto, tilesDosPontos } from './alturas';

const BH: [number, number] = [-43.9378, -19.9208];

describe('tileDoPonto', () => {
  it('usa a grade geográfica: dois tiles no nível 0, y a partir do norte', () => {
    expect(tileDoPonto(-90, 0, 0)).toEqual({ nivel: 0, x: 0, y: 0 });
    expect(tileDoPonto(90, 45, 1)).toEqual({ nivel: 1, x: 3, y: 0 });
    expect(tileDoPonto(...BH, 1)).toEqual({ nivel: 1, x: 1, y: 1 });
  });

  it('não sai da grade nas bordas do mundo', () => {
    expect(tileDoPonto(180, -90, 2)).toEqual({ nivel: 2, x: 7, y: 3 });
  });
});

describe('tilesDosPontos', () => {
  it('junta pontos vizinhos no mesmo tile fino', () => {
    expect(tilesDosPontos([BH, [-43.9379, -19.9209]])).toEqual([tileDoPonto(...BH, 12)]);
  });

  it('usa um nível mais grosso quando os pontos se espalham pelo estado', () => {
    const pontos: [number, number][] = [];
    for (let lon = -51; lon < -40; lon += 0.1) for (let lat = -22.9; lat < -14.3; lat += 0.1) pontos.push([lon, lat]);
    const tiles = tilesDosPontos(pontos);
    expect(tiles.length).toBeLessThanOrEqual(30);
    expect(tiles[0].nivel).toBeLessThan(12);
  });
});

describe('AlturasRelevo', () => {
  it('só responde depois de baixar e não baixa o mesmo tile duas vezes', async () => {
    const baixar = vi.fn(async () => () => 880);
    const a = new AlturasRelevo(baixar);
    expect(a.em(...BH)).toBeNull();
    expect(await Promise.all([a.garantir([BH]), a.garantir([BH])])).toEqual([true, true]);
    expect(a.em(...BH)).toBe(880);
    expect(await a.garantir([BH])).toBe(false);
    expect(baixar).toHaveBeenCalledTimes(1);
  });

  it('prefere o tile mais fino', async () => {
    const a = new AlturasRelevo(async (t) => () => t.nivel);
    const espalhados: [number, number][] = [BH];
    for (let i = 0; i < 40; i++) espalhados.push([-50 + i * 0.2, -16]);
    await a.garantir(espalhados);
    expect(a.em(...BH)).toBeLessThan(12);
    await a.garantir([BH]);
    expect(a.em(...BH)).toBe(12);
  });

  it('sem relevo, não responde nem repete o pedido', async () => {
    const baixar = vi.fn(async () => Promise.reject(new Error('sem tile')));
    const a = new AlturasRelevo(baixar);
    expect(await a.garantir([BH])).toBe(false);
    expect(await a.garantir([BH])).toBe(false);
    expect(a.em(...BH)).toBeNull();
    expect(baixar).toHaveBeenCalledTimes(1);
  });
});
