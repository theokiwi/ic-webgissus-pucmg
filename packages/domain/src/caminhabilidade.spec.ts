import { describe, expect, it } from 'vitest';
import {
  agregarEntorno,
  classificarDeclividade,
  lerVelocidade,
  normalizarVelocidade,
  tempoMaximoCaminhadaMin,
  type FacesEntorno,
} from './caminhabilidade.js';

describe('tempoMaximoCaminhadaMin', () => {
  it('tempo para andar o raio a 5,1 km/h, arredondado para cima', () => {
    expect(tempoMaximoCaminhadaMin(0.5)).toBe(6); // 5,88 min
    expect(tempoMaximoCaminhadaMin(1)).toBe(12); // 11,76 min
  });

  it('teto de 20 min para raios grandes', () => {
    expect(tempoMaximoCaminhadaMin(2)).toBe(20); // 23,5 min
    expect(tempoMaximoCaminhadaMin(100)).toBe(20);
  });

  it('valor exato em minutos não sobe um minuto por erro de ponto flutuante', () => {
    expect(tempoMaximoCaminhadaMin(0.85)).toBe(10); // 0,85 / 5,1 * 60 = 10
  });

  it('raio inválido dá erro', () => {
    expect(() => tempoMaximoCaminhadaMin(0)).toThrow();
    expect(() => tempoMaximoCaminhadaMin(Number.NaN)).toThrow();
  });
});

describe('velocidade a pé', () => {
  it('arredonda para 0,1 km/h e recusa fora de 3 a 6 km/h', () => {
    expect(normalizarVelocidade(4.234)).toBe(4.2);
    expect(normalizarVelocidade(3)).toBe(3);
    expect(normalizarVelocidade(6)).toBe(6);
    expect(normalizarVelocidade(2.9)).toBeNull();
    expect(normalizarVelocidade(6.1)).toBeNull();
    expect(normalizarVelocidade(Number.NaN)).toBeNull();
  });

  it('lê `vel`, aceita os links antigos com `ritmo` e tem 5,1 km/h como padrão', () => {
    expect(lerVelocidade('4.5', null)).toBe(4.5);
    expect(lerVelocidade('4.5', 'lento')).toBe(4.5);
    expect(lerVelocidade(null, 'lento')).toBe(3);
    expect(lerVelocidade('', 'rapido')).toBe(6);
    expect(lerVelocidade(undefined, undefined)).toBe(5.1);
    expect(lerVelocidade('12', null)).toBeNull();
    expect(lerVelocidade(null, 'corrida')).toBeNull();
  });
});

describe('classificarDeclividade', () => {
  it('limites inclusivos: 5, 8,33 e 15', () => {
    expect(classificarDeclividade(0)).toBe('plana');
    expect(classificarDeclividade(5)).toBe('plana');
    expect(classificarDeclividade(5.01)).toBe('nbr');
    expect(classificarDeclividade(8.33)).toBe('nbr');
    expect(classificarDeclividade(8.34)).toBe('ingreme');
    expect(classificarDeclividade(15)).toBe('ingreme');
    expect(classificarDeclividade(15.1)).toBe('muito_ingreme');
  });

  it('usa o módulo (descida conta como subida)', () => {
    expect(classificarDeclividade(-10)).toBe('ingreme');
  });

  it('sem dado é nulo', () => {
    expect(classificarDeclividade(null)).toBeNull();
    expect(classificarDeclividade(Number.NaN)).toBeNull();
  });
});

const sn = (sim: number, nao: number, nd = 0) => ({ sim, nao, nd });

function faces(p: Partial<FacesEntorno> = {}): FacesEntorno {
  return {
    faces: 100,
    circulacao: { pesada: 10, leve: 80, pedestre: 10, aquavia: 0, saltado: 0 },
    pavimentacao: sn(90, 10),
    bueiro: sn(50, 50),
    iluminacao: sn(95, 5),
    pontoOnibus: sn(10, 90),
    viaBicicleta: sn(0, 100),
    calcada: sn(80, 20),
    obstaculo: sn(20, 60, 20), // nd = 20 faces sem calçada
    rampa: sn(8, 72, 20),
    arborizacao: { nenhuma: 40, de1a2: 30, de3a4: 20, cincoOuMais: 10, saltado: 0 },
    ...p,
  };
}

describe('agregarEntorno', () => {
  it('um setor: percentuais sobre as faces declaradas', () => {
    const r = agregarEntorno([{ peso: 100, faces: faces({ calcada: sn(60, 30, 10) }) }]);
    expect(r.cobertura).toBe(1);
    expect(r.setores).toBe(1);
    expect(r.itens.calcada.pct).toBeCloseTo(60 / 90);
    expect(r.itens.calcada.semInformacao).toBeCloseTo(0.1);
  });

  it('obstáculo e rampa: base são as faces com calçada e não há "sem informação"', () => {
    const r = agregarEntorno([{ peso: 1, faces: faces() }]);
    expect(r.itens.obstaculo.pct).toBeCloseTo(20 / 80);
    expect(r.itens.obstaculo.semInformacao).toBeNull();
    expect(r.itens.rampa.pct).toBeCloseTo(8 / 80);
  });

  it('soma as faces de cada setor ponderadas pelo comprimento alcançável nele', () => {
    const a = faces({ faces: 100, calcada: sn(100, 0) });
    const b = faces({ faces: 50, calcada: sn(0, 50) });
    // 300 m em A e 100 m em B: pesos 0,75 e 0,25 → sim 75, não 12,5
    const r = agregarEntorno([
      { peso: 300, faces: a },
      { peso: 100, faces: b },
    ]);
    expect(r.itens.calcada.pct).toBeCloseTo(75 / 87.5);
    expect(r.facesPonderadas).toBeCloseTo(87.5);
  });

  it('setor sem Entorno reduz a cobertura, não os percentuais', () => {
    const r = agregarEntorno([
      { peso: 300, faces: faces({ calcada: sn(100, 0) }) },
      { peso: 100, faces: null },
    ]);
    expect(r.cobertura).toBeCloseTo(0.75);
    expect(r.itens.calcada.pct).toBe(1);
    expect(r.setores).toBe(1);
  });

  it('arborização e circulação sobre as faces observadas (saltado fora)', () => {
    const r = agregarEntorno([
      {
        peso: 1,
        faces: faces({
          arborizacao: { nenhuma: 50, de1a2: 25, de3a4: 0, cincoOuMais: 25, saltado: 100 },
          circulacao: { pesada: 0, leve: 50, pedestre: 50, aquavia: 0, saltado: 100 },
        }),
      },
    ]);
    expect(r.arborizacao.comArvore).toBeCloseTo(0.5);
    expect(r.arborizacao.cincoOuMais).toBeCloseTo(0.25);
    expect(r.circulacao.pedestre).toBeCloseTo(0.5);
  });

  it('nenhum dado: cobertura zero e percentuais nulos', () => {
    const r = agregarEntorno([{ peso: 10, faces: null }]);
    expect(r.cobertura).toBe(0);
    expect(r.itens.calcada.pct).toBeNull();
    expect(r.arborizacao.comArvore).toBeNull();
    expect(agregarEntorno([]).cobertura).toBe(0);
  });
});
