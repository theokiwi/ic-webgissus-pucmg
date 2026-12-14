/// <reference types="google.maps" />
import { rumo } from '../../core/camera';
import type { PontoRua } from '../mapa/controlador';

/**
 * Street View completo do Google (Maps JavaScript API), só na versão completa (ADR 0011).
 * A chave é de navegador e deve ser restrita por domínio no Google Cloud.
 */

let carregando: Promise<void> | null = null;

function carregarApi(chave: string): Promise<void> {
  if (typeof google !== 'undefined' && typeof google.maps?.importLibrary === 'function') return Promise.resolve();
  carregando ??= new Promise<void>((resolver, rejeitar) => {
    const cb = '__webgisGoogleMaps';
    (window as unknown as Record<string, unknown>)[cb] = () => resolver();
    const s = document.createElement('script');
    const p = new URLSearchParams({ key: chave, v: 'weekly', loading: 'async', callback: cb, language: 'pt-BR', region: 'BR' });
    s.src = `https://maps.googleapis.com/maps/api/js?${p.toString()}`;
    s.async = true;
    s.onerror = () => {
      carregando = null;
      s.remove();
      rejeitar(new Error('Falha ao carregar a API do Google Maps'));
    };
    document.head.append(s);
  });
  return carregando;
}

export interface SessaoRua {
  fechar(): void;
}

/**
 * Abre o panorama mais próximo do ponto, já olhando para ele.
 * Retorna null se não houver Street View num raio de ~100 m.
 */
export async function abrirGoogleStreetView(
  elemento: HTMLElement,
  chave: string,
  alvo: { lat: number; lon: number },
  aoMover: (p: PontoRua) => void,
): Promise<SessaoRua | null> {
  await carregarApi(chave);
  const sv = (await google.maps.importLibrary('streetView')) as google.maps.StreetViewLibrary;
  const servico = new sv.StreetViewService();
  let dado: google.maps.StreetViewResponse;
  try {
    dado = await servico.getPanorama({
      location: { lat: alvo.lat, lng: alvo.lon },
      radius: 100,
      preference: sv.StreetViewPreference.NEAREST,
      sources: [sv.StreetViewSource.OUTDOOR],
    });
  } catch {
    return null;
  }
  const loc = dado.data.location;
  if (!loc?.pano || !loc.latLng) return null;
  const de = { lat: loc.latLng.lat(), lon: loc.latLng.lng() };
  const panorama = new sv.StreetViewPanorama(elemento, {
    pano: loc.pano,
    pov: { heading: rumo(de, alvo), pitch: 5 },
    zoom: 0,
    addressControl: true,
    fullscreenControl: true,
    motionTracking: false,
    motionTrackingControl: false,
    showRoadLabels: true,
  });
  const avisar = () => {
    const p = panorama.getPosition();
    if (p) aoMover({ lat: p.lat(), lon: p.lng(), direcao: panorama.getPov().heading });
  };
  const ouvintes = [panorama.addListener('position_changed', avisar), panorama.addListener('pov_changed', avisar)];
  avisar();
  return {
    fechar: () => {
      ouvintes.forEach((o) => o.remove());
      panorama.setVisible(false);
    },
  };
}
