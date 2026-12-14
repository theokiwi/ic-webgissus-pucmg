/**
 * Mapa de sentimentos (ADR 0012): contratos da API e regras puras usadas pelo front.
 * A classificação dos posts acontece no ETL (pipelines/etl/sentimentos); aqui só se lê o resultado.
 */

export const FONTES_SENTIMENTO = ['bluesky', 'mastodon', 'youtube', 'reddit'] as const;
export type FonteSentimento = (typeof FONTES_SENTIMENTO)[number];
export const ROTULO_FONTE: Record<FonteSentimento, string> = {
  bluesky: 'Bluesky',
  mastodon: 'Mastodon',
  youtube: 'YouTube',
  reddit: 'Reddit',
};

export type ClasseSentimento = 'positivo' | 'neutro' | 'negativo';
export type TipoPosicao = 'exata' | 'unidade' | 'municipio';
export const ROTULO_POSICAO: Record<TipoPosicao, string> = {
  exata: 'Posição exata',
  unidade: 'Cita a unidade',
  municipio: 'Cita o município',
};

/** Eixos do Hourglass com os polos exibidos (P5). */
export const EIXOS_HOURGLASS = [
  { eixo: 'introspeccao', rotulo: 'Introspecção', positivo: 'alegria', negativo: 'tristeza' },
  { eixo: 'temperamento', rotulo: 'Temperamento', positivo: 'calma', negativo: 'raiva' },
  { eixo: 'atitude', rotulo: 'Atitude', positivo: 'agrado', negativo: 'aversao' },
  { eixo: 'sensibilidade', rotulo: 'Sensibilidade', positivo: 'entusiasmo', negativo: 'medo' },
] as const;
export type EixoHourglass = (typeof EIXOS_HOURGLASS)[number]['eixo'];
export type PoloEmocao = (typeof EIXOS_HOURGLASS)[number]['positivo' | 'negativo'];
export const POLOS_EMOCAO: readonly PoloEmocao[] = EIXOS_HOURGLASS.flatMap((e) => [e.positivo, e.negativo]);
export const ROTULO_POLO: Record<PoloEmocao, string> = {
  alegria: 'Alegria',
  tristeza: 'Tristeza',
  calma: 'Calma',
  raiva: 'Raiva',
  agrado: 'Agrado',
  aversao: 'Aversão',
  entusiasmo: 'Entusiasmo',
  medo: 'Medo',
};
export type EmocoesPost = Record<EixoHourglass, number>;

/** Posts ficam 7 dias (decisão do autor); o coroplético usa 30 dias e pede 5 posts (P4). */
export const RETENCAO_DIAS = 7;
export const DIAS_COROPLETICO = 30;
export const MIN_POSTS_COROPLETICO = 5;
export const RAIOS_KM = [2, 5, 10, 25, 50] as const;
export const MAX_TERMOS = 5;

export interface PostSentimentoDTO {
  rede: FonteSentimento;
  url: string;
  autor: string | null;
  texto: string;
  criadoEm: string; // ISO 8601
  polaridade: number; // -1..+1
  classe: ClasseSentimento;
  emocoes: EmocoesPost | null;
  tipoPosicao: TipoPosicao;
  cdMunicipio: string;
  nomeMunicipio: string;
  cnes: string | null;
  nomeUnidade: string | null;
  termos: string[];
  lon: number;
  lat: number;
}

export interface PostsSentimentoDTO {
  posts: PostSentimentoDTO[];
  /** Total que casa com o filtro (a lista pode vir cortada no limite). */
  total: number;
}

export interface SerieSentimentoDTO {
  dia: string; // AAAA-MM-DD, fuso de Brasília
  total: number;
  exata: number;
  unidade: number;
  municipio: number;
  positivo: number;
  neutro: number;
  negativo: number;
}

export interface SentimentoMunicipioDTO {
  cd: string;
  n: number;
  positivo: number;
  neutro: number;
  negativo: number;
  /** Média da polaridade; nula com menos de MIN_POSTS_COROPLETICO posts. */
  media: number | null;
  emocoes: Record<PoloEmocao, number>;
}

export interface ColetaSentimentoDTO {
  rede: FonteSentimento;
  /** Última coleta bem-sucedida (ISO) ou nula. */
  ultimaEm: string | null;
  /** A rede está sem credencial ou falhou na última tentativa. */
  ativa: boolean;
}

/** Média só quando há posts suficientes para não pintar o município por um post isolado (P4). */
export function mediaPolaridade(soma: number, n: number): number | null {
  return n >= MIN_POSTS_COROPLETICO ? soma / n : null;
}

export interface FiltroSentimentos {
  /** Município (IBGE, 7 dígitos). */
  e?: string;
  lat?: number;
  lon?: number;
  raio?: number;
  termos: string[];
  redes: FonteSentimento[];
  dias: number;
}

export const FILTRO_PADRAO: FiltroSentimentos = { termos: [], redes: [...FONTES_SENTIMENTO], dias: RETENCAO_DIAS };

/** Lê o filtro da URL (link compartilhável). Valores inválidos voltam ao padrão. */
export function lerFiltro(q: URLSearchParams): FiltroSentimentos {
  const f: FiltroSentimentos = { ...FILTRO_PADRAO, redes: [...FILTRO_PADRAO.redes] };
  const e = q.get('e');
  if (e && /^31\d{5}$/.test(e)) f.e = e;
  const lat = Number(q.get('lat'));
  const lon = Number(q.get('lon'));
  const raio = Number(q.get('raio'));
  if (q.has('lat') && q.has('lon') && Number.isFinite(lat) && Number.isFinite(lon)) {
    f.lat = lat;
    f.lon = lon;
    f.raio = (RAIOS_KM as readonly number[]).includes(raio) ? raio : 10;
  }
  f.termos = separarTermos(q.get('termos') ?? '');
  const redes = (q.get('redes') ?? '').split(',').filter((r): r is FonteSentimento =>
    (FONTES_SENTIMENTO as readonly string[]).includes(r),
  );
  if (redes.length) f.redes = [...new Set(redes)];
  const dias = Number(q.get('dias'));
  if (Number.isInteger(dias) && dias >= 1 && dias <= RETENCAO_DIAS) f.dias = dias;
  return f;
}

/** Filtro → query string (só o que difere do padrão). */
export function escreverFiltro(f: FiltroSentimentos): URLSearchParams {
  const q = new URLSearchParams();
  if (f.e) q.set('e', f.e);
  if (f.lat !== undefined && f.lon !== undefined) {
    q.set('lat', f.lat.toFixed(3)); // ~100 m: o centro da busca não precisa ser mais preciso
    q.set('lon', f.lon.toFixed(3));
    q.set('raio', String(f.raio ?? 10));
  }
  if (f.termos.length) q.set('termos', f.termos.join(','));
  if (f.redes.length && f.redes.length < FONTES_SENTIMENTO.length) q.set('redes', f.redes.join(','));
  if (f.dias !== RETENCAO_DIAS) q.set('dias', String(f.dias));
  return q;
}

/** "UPA, fila ,  vacina" → ['UPA', 'fila', 'vacina']: sem vazios, sem repetidos, até MAX_TERMOS, 2 a 40 letras. */
export function separarTermos(texto: string): string[] {
  const vistos = new Set<string>();
  const out: string[] = [];
  for (const bruto of texto.split(',')) {
    const t = bruto.trim().replace(/\s+/g, ' ');
    const k = t.toLocaleLowerCase('pt-BR');
    if (t.length < 2 || t.length > 40 || vistos.has(k)) continue;
    vistos.add(k);
    out.push(t);
    if (out.length === MAX_TERMOS) break;
  }
  return out;
}

/** Contagem dos polos de emoção na lista (o positivo se o eixo > 0, o negativo se < 0). */
export function contarEmocoes(posts: readonly Pick<PostSentimentoDTO, 'emocoes'>[]): Record<PoloEmocao, number> {
  const c = Object.fromEntries(POLOS_EMOCAO.map((p) => [p, 0])) as Record<PoloEmocao, number>;
  for (const { emocoes } of posts) {
    if (!emocoes) continue;
    for (const e of EIXOS_HOURGLASS) {
      const v = emocoes[e.eixo];
      if (v > 0) c[e.positivo]++;
      else if (v < 0) c[e.negativo]++;
    }
  }
  return c;
}

const COLUNAS_CSV = [
  'rede', 'criado_em', 'classe', 'polaridade', 'tipo_posicao', 'municipio', 'cd_municipio', 'cnes', 'unidade',
  'lat', 'lon', 'termos', ...EIXOS_HOURGLASS.map((e) => e.eixo), 'autor', 'url', 'texto',
] as const;

function celula(v: unknown): string {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** CSV (RFC 4180, vírgula, UTF-8 com BOM para abrir certo no Excel). */
export function postsParaCsv(posts: readonly PostSentimentoDTO[]): string {
  const linhas = [COLUNAS_CSV.join(',')];
  for (const p of posts) {
    linhas.push(
      [
        p.rede, p.criadoEm, p.classe, p.polaridade, p.tipoPosicao, p.nomeMunicipio, p.cdMunicipio, p.cnes,
        p.nomeUnidade, p.lat, p.lon, p.termos.join('; '), ...EIXOS_HOURGLASS.map((e) => p.emocoes?.[e.eixo] ?? ''),
        p.autor, p.url, p.texto,
      ].map(celula).join(','),
    );
  }
  return `﻿${linhas.join('\r\n')}\r\n`;
}
