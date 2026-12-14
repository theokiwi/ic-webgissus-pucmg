/**
 * Contas de câmera para trocar entre 2D (zoom do MapLibre) e 3D (distância da câmera no Cesium).
 * Funções puras; o zoom segue o MapLibre (tiles de 512 px).
 */

/** Metros por pixel no equador no zoom 0 do MapLibre (512 px): circunferência / 512. */
const MPP_Z0 = 40_075_016.686 / 512;
const M_POR_GRAU_LAT = 110_574;
const M_POR_GRAU_LON_EQUADOR = 111_320;

export function metrosPorPixel(zoom: number, lat: number): number {
  return (MPP_Z0 * Math.cos((lat * Math.PI) / 180)) / 2 ** zoom;
}

/** Distância da câmera ao alvo que mostra, na vertical da tela, o mesmo que o zoom do 2D. */
export function distanciaDoZoom(zoom: number, lat: number, alturaTelaPx: number, fovyRad: number): number {
  const visivel = metrosPorPixel(zoom, lat) * alturaTelaPx;
  return visivel / 2 / Math.tan(fovyRad / 2);
}

/** Inverso de `distanciaDoZoom`. */
export function zoomDaDistancia(distancia: number, lat: number, alturaTelaPx: number, fovyRad: number): number {
  const visivel = 2 * Math.max(distancia, 1) * Math.tan(fovyRad / 2);
  const mpp = visivel / Math.max(alturaTelaPx, 1);
  return Math.log2((MPP_Z0 * Math.cos((lat * Math.PI) / 180)) / mpp);
}

export interface Enquadramento {
  lon: number;
  lat: number;
  /** Metros por pixel que fazem o retângulo caber na área livre. */
  mpp: number;
}

/**
 * Centro e escala para o retângulo [oeste, sul, leste, norte] caber na parte da tela que os painéis
 * deixam livre (folgas em px), com o centro do retângulo no meio dessa área.
 */
export function enquadramento(
  bbox: readonly [number, number, number, number],
  larguraPx: number,
  alturaPx: number,
  folgas: { top: number; right: number; bottom: number; left: number },
  mppMinimo = 0,
): Enquadramento {
  const [o, s, l, n] = bbox;
  const latC = (s + n) / 2;
  const cosLat = Math.cos((latC * Math.PI) / 180);
  const largM = Math.max((l - o) * M_POR_GRAU_LON_EQUADOR * cosLat, 1);
  const altM = Math.max((n - s) * M_POR_GRAU_LAT, 1);
  const livreL = Math.max(larguraPx - folgas.left - folgas.right, 40);
  const livreA = Math.max(alturaPx - folgas.top - folgas.bottom, 40);
  const mpp = Math.max(largM / livreL, altM / livreA, mppMinimo);
  // O centro da área livre fica (left - right)/2 px à direita e (top - bottom)/2 px abaixo do centro da tela.
  const dxM = ((folgas.left - folgas.right) / 2) * mpp;
  const dyM = ((folgas.top - folgas.bottom) / 2) * mpp;
  return {
    lon: (o + l) / 2 - dxM / (M_POR_GRAU_LON_EQUADOR * cosLat),
    lat: latC + dyM / M_POR_GRAU_LAT,
    mpp,
  };
}

/** Rumo (graus, 0 = norte, sentido horário) de `a` para `b`. */
export function rumo(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const r = Math.PI / 180;
  const y = Math.sin((b.lon - a.lon) * r) * Math.cos(b.lat * r);
  const x = Math.cos(a.lat * r) * Math.sin(b.lat * r) - Math.sin(a.lat * r) * Math.cos(b.lat * r) * Math.cos((b.lon - a.lon) * r);
  return ((Math.atan2(y, x) / r) + 360) % 360;
}
