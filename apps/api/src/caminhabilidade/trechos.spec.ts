import {
  comprimentoM,
  contarCruzamentos,
  cortarLinha,
  declividadePct,
  distanciaM,
  montarTrechos,
  opcoesPedestre,
  pontoMedio,
  type Coord,
} from './trechos.js';

const crit = { ritmo: 'normal', calcada: false, iluminacao: false, cadeiraDeRodas: false } as const;

describe('opcoesPedestre', () => {
  it('só a velocidade do ritmo por padrão', () => {
    expect(opcoesPedestre(crit)).toEqual({ walking_speed: 5.1 });
    expect(opcoesPedestre({ ...crit, ritmo: 'lento' })).toEqual({ walking_speed: 3 });
  });

  it('calçada, iluminação e cadeira de rodas viram parâmetros do Valhalla', () => {
    expect(opcoesPedestre({ ritmo: 'rapido', calcada: true, iluminacao: true, cadeiraDeRodas: true })).toEqual({
      walking_speed: 6,
      sidewalk_factor: 0.5,
      walkway_factor: 0.5,
      use_lit: 1,
      type: 'wheelchair',
      max_grade: 8.33,
    });
  });
});

describe('geometria', () => {
  it('distância de 0,001 grau de latitude ≈ 111 m', () => {
    expect(distanciaM([-43.9, -19.9], [-43.9, -19.901])).toBeCloseTo(111.2, 0);
  });

  it('corta a linha na fração do comprimento', () => {
    const l: Coord[] = [
      [0, 0],
      [0, 0.001],
      [0, 0.002],
    ];
    const meio = cortarLinha(l, 0.5);
    expect(meio).toEqual([
      [0, 0],
      [0, 0.001],
    ]);
    const quarto = cortarLinha(l, 0.25);
    expect(quarto[1][1]).toBeCloseTo(0.0005, 6);
    expect(cortarLinha(l, 1)).toEqual(l);
    expect(comprimentoM(cortarLinha(l, 0.75))).toBeCloseTo(comprimentoM(l) * 0.75, 3);
  });

  it('ponto médio pela distância', () => {
    expect(pontoMedio([
      [0, 0],
      [0, 0.004],
    ])[1]).toBeCloseTo(0.002, 6);
  });
});

/** Feição como o /expansion devolve. */
const f = (id: number, pred: number, t: number, d: number, coords: Coord[]) => ({
  type: 'Feature',
  geometry: { type: 'LineString', coordinates: coords },
  properties: { edge_id: id, pred_edge_id: pred, duration: t, distance: d },
});

describe('montarTrechos', () => {
  const a: Coord = [0, 0];
  const b: Coord = [0, 0.0009]; // ~100 m
  const c: Coord = [0, 0.0018];
  const d: Coord = [0, 0.0027];

  it('início = fim da aresta anterior; comprimento = diferença de distância', () => {
    const r = montarTrechos(
      { features: [f(1, 999, 70, 100, [a, b]), f(2, 1, 140, 200, [b, c])] },
      600,
    );
    expect(r).toHaveLength(2);
    expect(r[1]).toMatchObject({ t0: 70, t1: 140, m: 100 });
  });

  it('aresta da origem (sem anterior): início pela velocidade média dela', () => {
    // 150 m acumulados em 105 s, mas a aresta tem ~100 m: os primeiros ~50 m foram na aresta oposta.
    const [t] = montarTrechos({ features: [f(1, 999, 105, 150, [a, b])] }, 600);
    const geom = comprimentoM([a, b]);
    expect(t.m).toBeCloseTo(geom, 3);
    expect(t.t0).toBeCloseTo(105 - (geom * 105) / 150, 3);
  });

  it('origem no meio de uma aresta longa: só o fim dela entra no desenho', () => {
    // Aresta a→d (~300 m), mas a caminhada só andou 100 m: começa perto de c e termina em d.
    const [t] = montarTrechos({ features: [f(1, 999, 70, 100, [a, b, c, d])] }, 600);
    expect(t).toMatchObject({ t0: 0, t1: 70 });
    expect(comprimentoM(t.coords)).toBeCloseTo(100, 0);
    expect(t.coords.at(-1)).toEqual(d);
    expect(distanciaM(t.coords[0], c)).toBeLessThan(1);
  });

  it('aresta da origem que passa do tempo máximo é cortada a partir da origem', () => {
    // 200 m em 140 s a partir de ~b; com 70 s de limite, vai de ~b até ~c.
    const [t] = montarTrechos({ features: [f(1, 999, 140, 200, [a, b, c, d])] }, 70);
    expect(t).toMatchObject({ t0: 0, t1: 70 });
    expect(t.m).toBeCloseTo(100);
    expect(distanciaM(t.coords[0], b)).toBeLessThan(1);
    expect(distanciaM(t.coords.at(-1)!, c)).toBeLessThan(1);
  });

  it('corta o trecho que cruza o tempo máximo e descarta os que começam depois', () => {
    const r = montarTrechos(
      {
        features: [f(1, 999, 70, 100, [a, b]), f(2, 1, 140, 200, [b, c]), f(3, 2, 210, 300, [c, d])],
      },
      105,
    );
    expect(r).toHaveLength(2);
    const cortado = r[1];
    expect(cortado.t1).toBe(105);
    expect(cortado.m).toBeCloseTo(50);
    expect(comprimentoM(cortado.coords)).toBeCloseTo(comprimentoM([b, c]) / 2, 1);
  });

  it('resposta sem features dá erro', () => {
    expect(() => montarTrechos({ error: 'x' }, 600)).toThrow();
  });
});

describe('declividadePct', () => {
  it('desnível ÷ comprimento, em módulo', () => {
    expect(declividadePct(800, 810, 100)).toBeCloseTo(10);
    expect(declividadePct(810, 800, 100)).toBeCloseTo(10);
  });

  it('nula sem altura ou em trecho curto', () => {
    expect(declividadePct(null, 800, 100)).toBeNull();
    expect(declividadePct(800, 805, 19.9)).toBeNull();
  });
});

describe('contarCruzamentos', () => {
  it('conta pontas com 3 ou mais trechos', () => {
    const o: Coord = [0, 0];
    const trechos = [
      { coords: [o, [0, 1]] as Coord[] },
      { coords: [o, [1, 0]] as Coord[] },
      { coords: [[-1, 0], o] as Coord[] },
      { coords: [[0, 1], [0, 2]] as Coord[] },
    ];
    expect(contarCruzamentos(trechos)).toBe(1);
  });
});
