import type { BBox, EstabelecimentoPontoProps, PesquisaPontoProps } from '@webgissus/domain';

export interface PontoFeature {
  type: 'Feature';
  geometry: { type: 'Point'; coordinates: [number, number] };
  properties: EstabelecimentoPontoProps;
}

export interface PontosCollection {
  type: 'FeatureCollection';
  features: PontoFeature[];
}

/** Resultado da pesquisa por tipo (ADR 0010): os pontos levam município e valor do critério. */
export interface PesquisaFeature extends PontoFeature {
  properties: PesquisaPontoProps;
}

export interface PesquisaCollection {
  type: 'FeatureCollection';
  features: PesquisaFeature[];
}

export interface CirculoFeature {
  type: 'Feature';
  geometry: { type: 'Polygon'; coordinates: [number, number][][] };
  properties: Record<string, never>;
}

const RAIO_TERRA_M = 6_371_008.8;

/** Gera um polígono circular geodésico em volta de `centro` com raio exato em metros. */
export function circuloGeoJSON(centro: { lat: number; lon: number }, raioMetros: number, passos = 64): CirculoFeature {
  const lat1 = (centro.lat * Math.PI) / 180;
  const lon1 = (centro.lon * Math.PI) / 180;
  const distAngular = raioMetros / RAIO_TERRA_M;
  const anel: [number, number][] = [];

  for (let i = 0; i <= passos; i++) {
    const azimute = (2 * Math.PI * i) / passos;
    const lat2 = Math.asin(
      Math.sin(lat1) * Math.cos(distAngular) + Math.cos(lat1) * Math.sin(distAngular) * Math.cos(azimute),
    );
    const lon2 =
      lon1 +
      Math.atan2(
        Math.sin(azimute) * Math.sin(distAngular) * Math.cos(lat1),
        Math.cos(distAngular) - Math.sin(lat1) * Math.sin(lat2),
      );
    anel.push([(lon2 * 180) / Math.PI, (lat2 * 180) / Math.PI]);
  }

  return {
    type: 'Feature',
    geometry: { type: 'Polygon', coordinates: [anel] },
    properties: {},
  };
}

/** Caixa envolvente [oeste, sul, leste, norte] de um círculo em metros. */
export function bboxDoCirculo(centro: { lat: number; lon: number }, raioMetros: number): BBox {
  const coords = circuloGeoJSON(centro, raioMetros, 32).geometry.coordinates[0];
  const lons = coords.map((c) => c[0]);
  const lats = coords.map((c) => c[1]);
  return [Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)];
}