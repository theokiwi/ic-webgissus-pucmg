import { ehTemaId, TEMA_PADRAO, type TemaId } from './temas';
import { CATEGORIAS, faixaValida, lerVelocidade, VELOCIDADE_KMH, type CategoriaSlug, type FiltroRede, type ModoRota } from '@webgissus/domain';
import { ehCorRuas, type CorRuas } from './caminhada';


export type Visao = 'mg' | 'macro' | 'regiao' | 'municipio' | 'estabelecimento' | 'perto';

export interface Ponto {
  lat: number;
  lon: number;
}

export const MODOS_ROTA: readonly ModoRota[] = ['auto', 'pedestre', 'bicicleta'];
export const RAIOS_KM = [0.5, 1, 2, 5, 30, 100] as const;
export type RaioKm = (typeof RAIOS_KM)[number];
export const RAIO_PADRAO: RaioKm = 0.5;

/** Tudo que a URL descreve: recarregar a página reconstrói a tela a partir disto. */
export interface EstadoRota {
  visao: Visao;
  /** Macrorregião, região de saúde ou município (IBGE, 7 dígitos), conforme a visão. */
  cd: string | null;
  cnes: string | null;
  tema: TemaId;
  /** Filtro de categoria na visão do município. */
  cat: CategoriaSlug | null;
  /** Filtro de rede (pública ou privada) aplicado às listas e ao mapa. */
  rede: FiltroRede;
  /** Filtro local por nome/bairro. */
  q: string;
  /** Visão `perto`: ponto de consulta (4 casas decimais, ver `arredondarCoord`). */
  ponto: Ponto | null;
  /** Visão `perto`: raio da busca em km (ex.: 0.5 = 500 m). */
  raio: RaioKm;
  /** Visão `perto`: nome do lugar buscado (bairro ou endereço); vazio quando o ponto veio do GPS ou do mapa. */
  onde: string;
  /** Ficha: modo da rota até o estabelecimento. */
  modoRota: ModoRota | null;
  /** Ficha: origem da rota (4 casas decimais). */
  de: Ponto | null;
  /** Camada de setores censitários ligada. */
  setores: boolean;
  /**
- Pesquisa por tipo de unidade (visões mg/macro/regiao, ADR 0010): TP_UNIDADE do CNES.
- O critério é o tema; `min` (inclusivo) e `max` (exclusivo) limitam o valor no município.
   */
  tipo: number | null;
  min: number | null;
  max: number | null;
  /** Visão `perto`: ruas alcançáveis a pé ligadas (ADR 0014). Os critérios abaixo só valem com ela. */
  ape: boolean;
  /** Velocidade a pé (km/h). */
  velocidade: number;
  /** Preferir calçadas. */
  calcada: boolean;
  /** Preferir ruas iluminadas. */
  luz: boolean;
  /** Perfil de cadeira de rodas. */
  cadeira: boolean;
  /** Pelo que as ruas a pé são coloridas. */
  corRuas: CorRuas;
}

export const ESTADO_INICIAL: EstadoRota = {
  visao: 'mg',
  cd: null,
  cnes: null,
  tema: TEMA_PADRAO,
  cat: null,
  rede: 'todas',
  q: '',
  ponto: null,
  raio: RAIO_PADRAO,
  onde: '',
  modoRota: null,
  de: null,
  setores: false,
  tipo: null,
  min: null,
  max: null,
  ape: false,
  velocidade: VELOCIDADE_KMH.padrao,
  calcada: false,
  luz: false,
  cadeira: false,
  corRuas: 'tempo',
};

/** Visões em que a pesquisa por tipo vale (as do painel de MG). */
export function visaoComPesquisa(v: Visao): boolean {
  return v === 'mg' || v === 'macro' || v === 'regiao';
}

const SO_DIGITOS = /^\d{1,12}$/;

/** Privacidade: a posição do usuário só entra na URL com ~11 m de precisão. */
export function arredondarCoord(n: number): number {
  return Math.round(n * 1e4) / 1e4;
}

function lerPonto(lat: string | null, lon: string | null): Ponto | null {
  if (lat === null || lon === null || lat.trim() === '' || lon.trim() === '') return null;
  const la = Number(lat);
  const lo = Number(lon);
  if (!Number.isFinite(la) || !Number.isFinite(lo) || Math.abs(la) > 90 || Math.abs(lo) > 180) return null;
  return { lat: arredondarCoord(la), lon: arredondarCoord(lo) };
}

function lerRaio(v: string | null): RaioKm {
  if (v === null || v.trim() === '') return RAIO_PADRAO;
  const n = Number(v);
  return (RAIOS_KM as readonly number[]).includes(n) ? (n as RaioKm) : RAIO_PADRAO;
}

function lerNumero(v: string | null): number | null {
  if (v === null || v.trim() === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function lerTipo(v: string | null): number | null {
  const n = lerNumero(v);
  return n !== null && Number.isInteger(n) && n >= 1 && n <= 99 ? n : null;
}

/** Faixa inválida (mínimo >= máximo) é descartada inteira. */
function lerPesquisa(params: URLSearchParams): Pick<EstadoRota, 'tipo' | 'min' | 'max'> {
  const tipo = lerTipo(params.get('tipo'));
  if (tipo === null) return { tipo: null, min: null, max: null };
  const faixa = { min: lerNumero(params.get('min')), max: lerNumero(params.get('max')) };
  return faixaValida(faixa) ? { tipo, ...faixa } : { tipo, min: null, max: null };
}

function ehModo(v: string | null): v is ModoRota {
  return v !== null && (MODOS_ROTA as readonly string[]).includes(v);
}

function ehCategoria(v: string | null): v is CategoriaSlug {
  return v !== null && CATEGORIAS.some((c) => c.slug === v);
}

function ehRede(v: string | null): v is FiltroRede {
  return v === 'publica' || v === 'privada' || v === 'todas';
}

/** Camada a pé e seus critérios (só com `ape=1`; sem ela, voltam ao padrão). */
function lerCaminhada(params: URLSearchParams): Pick<EstadoRota, 'ape' | 'velocidade' | 'calcada' | 'luz' | 'cadeira' | 'corRuas'> {
  if (params.get('ape') !== '1') {
    const { ape, velocidade, calcada, luz, cadeira, corRuas } = ESTADO_INICIAL;
    return { ape, velocidade, calcada, luz, cadeira, corRuas };
  }
  const cor = params.get('cor');
  return {
    ape: true,
    // Links antigos traziam `ritmo=lento|normal|rapido`.
    velocidade: lerVelocidade(params.get('vel'), params.get('ritmo')) ?? ESTADO_INICIAL.velocidade,
    calcada: params.get('calcada') === '1',
    luz: params.get('luz') === '1',
    cadeira: params.get('cadeira') === '1',
    corRuas: ehCorRuas(cor) ? cor : ESTADO_INICIAL.corRuas,
  };
}

/** Interpreta uma URL (`/municipio/3106200?cat=hospital`). URLs inválidas voltam à visão de MG. */
export function parseRota(url: string): EstadoRota {
  const semHash = url.split('#')[0];
  const [caminho, consulta = ''] = semHash.split('?');
  const params = new URLSearchParams(consulta);
  const segs = caminho.split('/').filter(Boolean).map(decodeURIComponent);

  const temaParam = params.get('tema');
  const catParam = params.get('cat');
  const base: EstadoRota = {
    ...ESTADO_INICIAL,
    tema: ehTemaId(temaParam) ? temaParam : TEMA_PADRAO,
    cat: ehCategoria(catParam) ? catParam : null,
    rede: ehRede(params.get('rede')) ? (params.get('rede') as FiltroRede) : 'todas',
    q: (params.get('q') ?? '').slice(0, 80),
    setores: params.get('setores') === '1',
  };

  const [tipo, id] = segs;
  if (segs.length === 1 && tipo === 'perto') {
    return {
      ...base,
      visao: 'perto',
      ponto: lerPonto(params.get('lat'), params.get('lon')),
      raio: lerRaio(params.get('raio')),
      onde: (params.get('onde') ?? '').trim().slice(0, 80),
      ...lerCaminhada(params),
    };
  }
  if (segs.length === 2 && SO_DIGITOS.test(id)) {
    if (tipo === 'macro' || tipo === 'regiao') return { ...base, ...lerPesquisa(params), visao: tipo, cd: id };
    if (tipo === 'municipio') return { ...base, visao: tipo, cd: id };
    if (tipo === 'estabelecimento') {
      const deParam = params.get('de')?.split(',') ?? [];
      const modoParam = params.get('rota');
      return {
        ...base,
        visao: 'estabelecimento',
        cnes: id,
        modoRota: ehModo(modoParam) ? modoParam : null,
        de: lerPonto(deParam[0] ?? null, deParam[1] ?? null),
      };
    }
  }
  return { ...base, ...lerPesquisa(params), cat: null, q: '' };
}

/** Inverso de `parseRota`; omite parâmetros com valor padrão. */
export function montarUrl(e: EstadoRota): string {
  let caminho = '/';
  if (e.visao === 'macro' || e.visao === 'regiao' || e.visao === 'municipio') {
    if (e.cd) caminho = `/${e.visao}/${e.cd}`;
  } else if (e.visao === 'estabelecimento' && e.cnes) {
    caminho = `/estabelecimento/${e.cnes}`;
  } else if (e.visao === 'perto') {
    caminho = '/perto';
  }
  const usaFiltros = e.visao === 'municipio' || e.visao === 'estabelecimento' || e.visao === 'perto';
  const params = new URLSearchParams();
  if (e.visao === 'perto' && e.ponto) {
    params.set('lat', String(arredondarCoord(e.ponto.lat)));
    params.set('lon', String(arredondarCoord(e.ponto.lon)));
    if (e.raio !== RAIO_PADRAO) params.set('raio', String(e.raio));
    if (e.onde.trim()) params.set('onde', e.onde.trim());
    if (e.ape) {
      params.set('ape', '1');
      if (e.velocidade !== ESTADO_INICIAL.velocidade) params.set('vel', String(e.velocidade));
      if (e.calcada) params.set('calcada', '1');
      if (e.luz) params.set('luz', '1');
      if (e.cadeira) params.set('cadeira', '1');
      if (e.corRuas !== ESTADO_INICIAL.corRuas) params.set('cor', e.corRuas);
    }
  }
  if (e.visao === 'estabelecimento' && e.modoRota) {
    params.set('rota', e.modoRota);
    if (e.de) params.set('de', `${arredondarCoord(e.de.lat)},${arredondarCoord(e.de.lon)}`);
  }
  if (e.tema !== TEMA_PADRAO) params.set('tema', e.tema);
  if (e.setores) params.set('setores', '1');
  if (visaoComPesquisa(e.visao) && e.tipo !== null) {
    params.set('tipo', String(e.tipo));
    if (e.min !== null) params.set('min', String(e.min));
    if (e.max !== null) params.set('max', String(e.max));
  }
  if (usaFiltros && e.cat) params.set('cat', e.cat);
  if (usaFiltros && e.rede !== 'todas') params.set('rede', e.rede);
  if (usaFiltros && e.q.trim()) params.set('q', e.q.trim());
  // A vírgula de `de=lat,lon` é legal em query string; deixa a URL legível.
  const s = params.toString().replace(/%2C/gi, ',');
  return s ? `${caminho}?${s}` : caminho;
}