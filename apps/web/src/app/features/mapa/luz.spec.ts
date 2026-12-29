import { describe, expect, it } from 'vitest';
import { luzDoDia } from './luz';

describe('luzDoDia', () => {
  it('o sol vai de leste a oeste passando pelo norte', () => {
    expect(luzDoDia(6).azimute).toBe(90);
    expect(luzDoDia(12).azimute).toBe(0);
    expect(luzDoDia(18).azimute).toBe(270);
  });
  it('de dia é alto e claro; nas pontas do dia, baixo e escuro', () => {
    expect(luzDoDia(12).zenite).toBeLessThan(25);
    expect(luzDoDia(12).brilho).toBe(1);
    expect(luzDoDia(5).zenite).toBe(85);
    expect(luzDoDia(19).brilho).toBeLessThan(0.5);
  });
});
