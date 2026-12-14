import { isPlatformBrowser } from '@angular/common';
import { DOCUMENT, effect, inject, Injectable, PLATFORM_ID, signal } from '@angular/core';

export type ModoMapa = '2d' | '3d';
export type Base3d = 'satelite' | 'ruas';

/** Camadas OSM opcionais (ADR 0011), as mesmas no 2D e no 3D. */
export interface CamadasOsm {
  rodovias: boolean;
  protegidas: boolean;
  usoSolo: boolean;
}

/** Opções só do modo 3D. */
export interface Opcoes3d {
  base: Base3d;
  predios: boolean;
  /** Exagero vertical do relevo (1 = real). */
  exagero: number;
  /** Iluminação do sol pela hora do dia (com sombras no computador). */
  luzSolar: boolean;
  /** Hora local (0–24) usada na luz do sol. */
  hora: number;
}

export const EXAGEROS = [1, 1.5, 2, 3] as const;

const CHAVE = 'webgissus.mapa';

interface Gravado {
  modo?: ModoMapa;
  camadas?: Partial<CamadasOsm>;
  opcoes3d?: Partial<Opcoes3d>;
}

/** Preferências de visualização do mapa, gravadas no aparelho. */
@Injectable({ providedIn: 'root' })
export class PreferenciasMapaService {
  private readonly navegador = isPlatformBrowser(inject(PLATFORM_ID));

  readonly modo = signal<ModoMapa>('2d');
  readonly camadas = signal<CamadasOsm>({ rodovias: true, protegidas: false, usoSolo: false });
  readonly opcoes3d = signal<Opcoes3d>({ base: 'satelite', predios: true, exagero: 1.5, luzSolar: false, hora: 10 });

  constructor() {
    if (!this.navegador) return;
    const g = this.ler();
    // ?modo=3d na URL abre direto no globo (link compartilhável).
    const daUrl = new URLSearchParams(inject(DOCUMENT).location.search).get('modo');
    const modo = daUrl === '3d' || daUrl === '2d' ? daUrl : g.modo;
    if (modo === '3d' || modo === '2d') this.modo.set(modo);
    if (g.camadas) this.camadas.update((c) => ({ ...c, ...limparBooleanos(g.camadas!) }));
    if (g.opcoes3d) this.opcoes3d.update((o) => ({ ...o, ...limparOpcoes(g.opcoes3d!) }));
    effect(() => {
      const dado: Gravado = { modo: this.modo(), camadas: this.camadas(), opcoes3d: this.opcoes3d() };
      try {
        localStorage.setItem(CHAVE, JSON.stringify(dado));
      } catch {
        // sem armazenamento: preferências valem só nesta visita
      }
    });
  }

  alternarCamada(nome: keyof CamadasOsm): void {
    this.camadas.update((c) => ({ ...c, [nome]: !c[nome] }));
  }

  definir3d<K extends keyof Opcoes3d>(nome: K, valor: Opcoes3d[K]): void {
    this.opcoes3d.update((o) => ({ ...o, [nome]: valor }));
  }

  private ler(): Gravado {
    try {
      const s = localStorage.getItem(CHAVE);
      const v: unknown = s ? JSON.parse(s) : {};
      return v && typeof v === 'object' ? (v as Gravado) : {};
    } catch {
      return {};
    }
  }
}

function limparBooleanos(c: Partial<CamadasOsm>): Partial<CamadasOsm> {
  return Object.fromEntries(Object.entries(c).filter(([, v]) => typeof v === 'boolean'));
}

function limparOpcoes(o: Partial<Opcoes3d>): Partial<Opcoes3d> {
  const r: Partial<Opcoes3d> = {};
  if (o.base === 'satelite' || o.base === 'ruas') r.base = o.base;
  if (typeof o.predios === 'boolean') r.predios = o.predios;
  if (typeof o.exagero === 'number' && (EXAGEROS as readonly number[]).includes(o.exagero)) r.exagero = o.exagero;
  if (typeof o.luzSolar === 'boolean') r.luzSolar = o.luzSolar;
  if (typeof o.hora === 'number' && o.hora >= 0 && o.hora <= 24) r.hora = o.hora;
  return r;
}
