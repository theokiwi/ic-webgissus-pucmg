import { dentro, limitesDoTile, tileDoPonto } from './vetorial';

describe('vetorial (3D)', () => {
  it('tile do ponto e limites do tile batem (Belo Horizonte, z10)', () => {
    const { x, y, fx, fy } = tileDoPonto(-43.94, -19.92, 10);
    const l = limitesDoTile(10, x, y);
    expect(l.oeste).toBeLessThanOrEqual(-43.94);
    expect(l.leste).toBeGreaterThan(-43.94);
    expect(l.sul).toBeLessThanOrEqual(-19.92);
    expect(l.norte).toBeGreaterThan(-19.92);
    expect(fx).toBeGreaterThanOrEqual(0);
    expect(fy).toBeLessThan(1);
  });

  it('z0 cobre o mundo', () => {
    const l = limitesDoTile(0, 0, 0);
    expect(l.oeste).toBe(-180);
    expect(l.leste).toBe(180);
    expect(l.norte).toBeCloseTo(85.0511, 3);
  });

  it('ponto em polígono respeita buracos', () => {
    const externo = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
      { x: 0, y: 10 },
    ];
    const buraco = [
      { x: 4, y: 4 },
      { x: 6, y: 4 },
      { x: 6, y: 6 },
      { x: 4, y: 6 },
    ];
    expect(dentro(2, 2, [externo, buraco])).toBe(true);
    expect(dentro(5, 5, [externo, buraco])).toBe(false);
    expect(dentro(12, 5, [externo])).toBe(false);
  });
});
