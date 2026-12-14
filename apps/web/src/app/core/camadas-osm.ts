/**
 * Estilo das camadas OSM (ADR 0011), usado no 2D (MapLibre), no 3D (canvas) e na legenda.
 * Cores e larguras são decisão de visualização do agente, não regra de negócio.
 */

export const TILES_OSM = {
  rodovias: { arquivo: 'osm-rodovias.pmtiles', camada: 'rodovias' },
  protegidas: { arquivo: 'osm-protegidas.pmtiles', camada: 'areas_protegidas' },
  usoSolo: { arquivo: 'osm-uso-solo.pmtiles', camada: 'uso_solo' },
} as const;

export const ATRIBUICAO_OSM = '© colaboradores do OpenStreetMap (Geofabrik)';

export type ClasseUsoSolo = 'floresta' | 'parque' | 'residencial' | 'lavoura' | 'industrial';

export const USO_SOLO: readonly { classe: ClasseUsoSolo; rotulo: string; cor: string }[] = [
  { classe: 'floresta', rotulo: 'Floresta', cor: '#2e7d32' },
  { classe: 'parque', rotulo: 'Parque', cor: '#8bc34a' },
  { classe: 'residencial', rotulo: 'Residencial', cor: '#ab47bc' },
  { classe: 'lavoura', rotulo: 'Lavoura', cor: '#f9a825' },
  { classe: 'industrial', rotulo: 'Industrial', cor: '#6d4c41' },
];
export const OPACIDADE_USO_SOLO = 0.38;

export const COR_PROTEGIDA = '#1b5e20';
export const OPACIDADE_PROTEGIDA = 0.22;

export type ClasseVia = 'rodovia' | 'principal' | 'secundaria';

/** Cor e largura (px no zoom 12) de cada classe de via. */
export const VIAS: Record<ClasseVia, { rotulo: string; cor: string; largura: number }> = {
  rodovia: { rotulo: 'Rodovia', cor: '#ef6c00', largura: 3.2 },
  principal: { rotulo: 'Avenida principal', cor: '#fbc02d', largura: 2.4 },
  secundaria: { rotulo: 'Via secundária', cor: '#fff59d', largura: 1.6 },
};
export const COR_CONTORNO_VIA = 'rgba(33,33,33,0.75)';

export const ROTULO_AREA_PROTEGIDA: Record<string, string> = {
  parque_nacional: 'Parque nacional',
  reserva_natural: 'Reserva natural',
  iucn_1: 'Área protegida (IUCN I)',
  iucn_2: 'Área protegida (IUCN II)',
  iucn_3: 'Monumento natural (IUCN III)',
  iucn_4: 'Área protegida (IUCN IV)',
  iucn_5: 'Paisagem protegida (IUCN V)',
  iucn_6: 'Uso sustentável (IUCN VI)',
  iucn_7: 'Área protegida',
};

/** Texto do rótulo da via: nome, número da rodovia ou os dois. */
export function rotuloVia(p: Record<string, unknown>): string | null {
  const nome = typeof p['nome'] === 'string' ? p['nome'] : null;
  const ref = typeof p['ref'] === 'string' ? p['ref'].replace(/;/g, ' / ') : null;
  if (nome && ref) return `${nome} (${ref})`;
  return nome ?? ref;
}
