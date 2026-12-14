import { BadRequestException } from '@nestjs/common';
import {
  DIAS_COROPLETICO,
  FONTES_SENTIMENTO,
  MAX_TERMOS,
  RAIOS_KM,
  RETENCAO_DIAS,
  separarTermos,
  type FonteSentimento,
} from '@webgissus/domain';
import { parseDigitosOpcional, parseNumero, validarCoordenada, type Texto } from '../common/params.js';

export interface FiltroPosts {
  municipio: string | null;
  centro: { lat: number; lon: number; raioM: number } | null;
  /** Termos já normalizados (minúsculas, sem acento) e escapados para regex do Postgres. */
  termos: string[];
  redes: FonteSentimento[];
  dias: number;
}

const ACENTOS = 'áàâãäåéèêëíìîïóòôõöúùûüçñ';
const SEM_ACENTO = 'aaaaaaeeeeiiiiooooouuuucn';
/** Expressão SQL que normaliza um texto como `normalizarTermo` (o banco não precisa da extensão unaccent). */
export const SQL_NORMALIZA = (col: string) => `translate(lower(${col}), '${ACENTOS}', '${SEM_ACENTO}')`;

export function normalizarTermo(t: string): string {
  return t
    .toLowerCase()
    .replace(new RegExp(`[${ACENTOS}]`, 'g'), (c) => SEM_ACENTO[ACENTOS.indexOf(c)]!)
    .replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function parseRedes(valor: Texto): FonteSentimento[] {
  if (valor === undefined || valor === '') return [...FONTES_SENTIMENTO];
  const redes = valor.split(',').map((r) => r.trim());
  const invalidas = redes.filter((r) => !(FONTES_SENTIMENTO as readonly string[]).includes(r));
  if (invalidas.length) throw new BadRequestException(`redes inválidas: ${invalidas.join(', ')}`);
  return [...new Set(redes)] as FonteSentimento[];
}

export function parseDias(valor: Texto, max: number, padrao: number): number {
  if (valor === undefined || valor === '') return padrao;
  const n = Number(valor);
  if (!Number.isInteger(n) || n < 1 || n > max) throw new BadRequestException(`dias deve ser um inteiro entre 1 e ${max}`);
  return n;
}

export function parseTermos(valor: Texto): string[] {
  if (valor === undefined || valor === '') return [];
  if (valor.split(',').length > MAX_TERMOS * 2) throw new BadRequestException(`no máximo ${MAX_TERMOS} termos`);
  return separarTermos(valor).map(normalizarTermo);
}

export function parseFiltroPosts(q: Record<string, Texto>): FiltroPosts {
  let centro: FiltroPosts['centro'] = null;
  if (q['lat'] !== undefined || q['lon'] !== undefined || q['raio'] !== undefined) {
    const { lat, lon } = validarCoordenada(parseNumero(q['lat'], 'lat'), parseNumero(q['lon'], 'lon'));
    const raio = parseNumero(q['raio'], 'raio');
    if (!(RAIOS_KM as readonly number[]).includes(raio)) {
      throw new BadRequestException(`raio deve ser um destes (km): ${RAIOS_KM.join(', ')}`);
    }
    centro = { lat, lon, raioM: raio * 1000 };
  }
  return {
    municipio: parseDigitosOpcional(q['e'], 7, 'e'),
    centro,
    termos: parseTermos(q['termos']),
    redes: parseRedes(q['redes']),
    dias: parseDias(q['dias'], RETENCAO_DIAS, RETENCAO_DIAS),
  };
}

export function parseFiltroMunicipios(q: Record<string, Texto>) {
  return { redes: parseRedes(q['redes']), dias: parseDias(q['dias'], 365, DIAS_COROPLETICO) };
}
