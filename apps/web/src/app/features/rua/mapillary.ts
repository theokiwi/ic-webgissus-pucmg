import type { PontoRua } from '../mapa/controlador';
import type { SessaoRua } from './google-street-view';

/**
 * Imagens de rua do Mapillary: gratuitas e sem cartão (token de cliente), usadas na versão gratuita
 * (ADR 0011). A cobertura no interior de MG é irregular; sem imagem perto, o painel oferece o link do Google.
 */

interface ImagemMapillary {
  id: string;
  computed_geometry?: { coordinates: [number, number] };
  geometry?: { coordinates: [number, number] };
  captured_at?: number;
}

export interface ImagemProxima {
  id: string;
  lat: number;
  lon: number;
  capturadaEm: Date | null;
  distanciaM: number;
}

function distancia(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const r = Math.PI / 180;
  const dx = (b.lon - a.lon) * r * Math.cos(((a.lat + b.lat) / 2) * r);
  const dy = (b.lat - a.lat) * r;
  return Math.hypot(dx, dy) * 6_371_000;
}

/** Imagem mais próxima do ponto (busca em ~150 m e depois em ~600 m). */
export async function imagemProxima(token: string, alvo: { lat: number; lon: number }): Promise<ImagemProxima | null> {
  for (const graus of [0.0015, 0.006]) {
    const bbox = [alvo.lon - graus, alvo.lat - graus, alvo.lon + graus, alvo.lat + graus].map((v) => v.toFixed(6)).join(',');
    const p = new URLSearchParams({ access_token: token, fields: 'id,computed_geometry,geometry,captured_at', bbox, limit: '100' });
    const r = await fetch(`https://graph.mapillary.com/images?${p.toString()}`);
    if (!r.ok) throw new Error(`Mapillary ${r.status}`);
    const corpo = (await r.json()) as { data?: ImagemMapillary[] };
    const imagens = (corpo.data ?? [])
      .map((i) => {
        const c = i.computed_geometry?.coordinates ?? i.geometry?.coordinates;
        if (!c) return null;
        const ll = { lon: c[0], lat: c[1] };
        return { id: i.id, ...ll, capturadaEm: i.captured_at ? new Date(i.captured_at) : null, distanciaM: distancia(alvo, ll) };
      })
      .filter((i): i is ImagemProxima => i !== null)
      .sort((a, b) => a.distanciaM - b.distanciaM);
    if (imagens.length) return imagens[0];
  }
  return null;
}

function carregarCss(): void {
  if (document.querySelector('link[data-mapillary]')) return;
  const css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = '/mapillary/mapillary.css';
  css.dataset['mapillary'] = '';
  document.head.append(css);
}

export async function abrirMapillary(
  elemento: HTMLElement,
  token: string,
  imagem: ImagemProxima,
  aoMover: (p: PontoRua) => void,
): Promise<SessaoRua> {
  carregarCss();
  const { Viewer } = await import('mapillary-js');
  const viewer = new Viewer({ accessToken: token, container: elemento, imageId: imagem.id, component: { cover: false } });
  let atual: PontoRua = { lat: imagem.lat, lon: imagem.lon, direcao: null };
  viewer.on('image', (e) => {
    const ll = e.image?.lngLat;
    if (ll) atual = { lat: ll.lat, lon: ll.lng, direcao: atual.direcao };
    aoMover(atual);
  });
  viewer.on('bearing', (e) => {
    atual = { ...atual, direcao: e.bearing };
    aoMover(atual);
  });
  aoMover(atual);
  return { fechar: () => viewer.remove() };
}
