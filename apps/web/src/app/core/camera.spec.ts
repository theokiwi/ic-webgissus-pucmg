import { distanciaDoZoom, enquadramento, metrosPorPixel, rumo, zoomDaDistancia } from './camera';

describe('camera', () => {
  const fovy = Math.PI / 3;

  it('metros por pixel caem pela metade a cada zoom', () => {
    expect(metrosPorPixel(10, 0) / metrosPorPixel(11, 0)).toBeCloseTo(2, 6);
    expect(metrosPorPixel(0, 0)).toBeCloseTo(78271.5, 0);
  });

  it('zoom e distância são inversos', () => {
    for (const z of [5, 9.5, 14, 17]) {
      const d = distanciaDoZoom(z, -19.9, 800, fovy);
      expect(zoomDaDistancia(d, -19.9, 800, fovy)).toBeCloseTo(z, 6);
    }
  });

  it('mais perto = zoom maior', () => {
    expect(zoomDaDistancia(1000, -19.9, 800, fovy)).toBeGreaterThan(zoomDaDistancia(10000, -19.9, 800, fovy));
  });

  it('enquadramento sem folgas centra no retângulo', () => {
    const e = enquadramento([-44, -20, -43, -19], 1000, 1000, { top: 0, right: 0, bottom: 0, left: 0 });
    expect(e.lon).toBeCloseTo(-43.5, 6);
    expect(e.lat).toBeCloseTo(-19.5, 6);
  });

  it('painel à esquerda empurra o centro da câmera para oeste (alvo aparece à direita)', () => {
    const e = enquadramento([-44, -20, -43, -19], 1000, 800, { top: 0, right: 0, bottom: 0, left: 400 });
    expect(e.lon).toBeLessThan(-43.5);
    expect(e.lat).toBeCloseTo(-19.5, 6);
  });

  it('painel embaixo empurra o centro para o sul (alvo aparece acima)', () => {
    const e = enquadramento([-44, -20, -43, -19], 400, 800, { top: 0, right: 0, bottom: 360, left: 0 });
    expect(e.lat).toBeLessThan(-19.5);
  });

  it('respeita a escala mínima', () => {
    const e = enquadramento([-44, -20, -43.999, -19.999], 1000, 1000, { top: 0, right: 0, bottom: 0, left: 0 }, 5);
    expect(e.mpp).toBe(5);
  });

  it('rumo: norte 0, leste 90', () => {
    expect(rumo({ lat: 0, lon: 0 }, { lat: 1, lon: 0 })).toBeCloseTo(0, 6);
    expect(rumo({ lat: 0, lon: 0 }, { lat: 0, lon: 1 })).toBeCloseTo(90, 6);
    expect(rumo({ lat: 0, lon: 0 }, { lat: -1, lon: 0 })).toBeCloseTo(180, 6);
  });
});
