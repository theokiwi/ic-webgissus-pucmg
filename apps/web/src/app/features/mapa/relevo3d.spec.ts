import { describe, expect, it } from 'vitest';
import { proximaDensidade } from './relevo3d';

describe('proximaDensidade', () => {
  it('baixa quando os quadros demoram, até o mínimo', () => {
    expect(proximaDensidade(1.5, 40, 1.5)).toBeCloseTo(1.2);
    expect(proximaDensidade(0.8, 90, 1.5)).toBe(0.75);
  });
  it('sobe quando sobra folga, até o máximo do aparelho', () => {
    expect(proximaDensidade(1, 12, 1.5)).toBeCloseTo(1.15);
    expect(proximaDensidade(1.45, 12, 1.5)).toBe(1.5);
  });
  it('no meio-termo não mexe', () => expect(proximaDensidade(1, 24, 1.5)).toBe(1));
});
