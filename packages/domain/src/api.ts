/**
 * Contrato HTTP entre apps/api e apps/web. Prefixo de todas as rotas: /api
 * Esquema do banco correspondente: infra/db/001_schema.sql
 */
import type { CategoriaSlug } from './categorias.js';
import type { IndicadorMunicipal } from './pesquisa.js';
import type {
  ClasseCalcada,
  ClasseDeclividade,
  ClasseIluminacao,
  ClasseLisura,
  ClasseSuperficie,
  CriteriosCaminhada,
  EntornoAgregado,
} from './caminhabilidade.js';

/** GET /api/meta */
export interface MetaDTO {
  competencia: string; // 'AAAAMM'
  atualizadoEm: string; // ISO 8601 da carga
  totais: { municipios: number; estabelecimentos: number; populacao: number };
  porCategoria: Record<CategoriaSlug, number>;
  /** true quando o servidor calcula e desenha rotas (Valhalla configurado); senão o site só oferece links externos. */
  rotas: boolean;
  /** Tokens públicos (de navegador) dos serviços do mapa 3D e do Street View; null = não configurado (ADR 0011). */
  mapas: TokensMapas;
}

export interface TokensMapas {
  /** Cesium ion (plano Community): relevo, imagens Bing, OSM Buildings e, na versão completa, prédios do Google. */
  cesiumIon: string | null;
  /** Mapillary: imagens de rua gratuitas (versão gratuita). */
  mapillary: string | null;
  /** Google Maps JavaScript API: Street View completo (versão completa). */
  googleMaps: string | null;
}

/** GET /api/regioes — macrorregiões com suas regiões de saúde (sem geometria). */
export interface MacrorregiaoDTO {
  cd: string;
  nome: string;
  bbox: BBox;
  regioes: { cd: string; nome: string; bbox: BBox }[];
}

/** [oeste, sul, leste, norte] em graus. */
export type BBox = [number, number, number, number];

/** GET /api/municipios?macro=&regiao= */
export interface MunicipioResumoDTO {
  cd: string; // IBGE 7 dígitos
  nome: string;
  cdRegiao: string;
  cdMacro: string;
  populacao: number | null;
  areaKm2: number | null;
  densidade: number | null;
  totalEstabelecimentos: number;
  porCategoria: Partial<Record<CategoriaSlug, number>>;
}

/** GET /api/municipios/:cd */
export interface MunicipioDTO extends MunicipioResumoDTO {
  nomeRegiao: string;
  nomeMacro: string;
  bbox: BBox;
  /** Estabelecimentos por 10 mil habitantes. */
  estabelecimentosPor10mil: number | null;
}

/** CO_NATUREZA_JUR do CNES, classificado pelo 1º dígito (ADR 0003). */
export type Natureza =
  | 'publica'
  | 'empresarial'
  | 'sem_fins_lucrativos'
  | 'pessoa_fisica'
  | 'nao_informada';

/** Propriedades de cada Feature em GET /api/municipios/:cd/estabelecimentos (GeoJSON FeatureCollection<Point>). */
export interface EstabelecimentoPontoProps {
  cnes: string;
  nome: string;
  categoria: CategoriaSlug;
  natureza: Natureza;
  bairro: string | null;
  sempreAberto: boolean;
  coordOk: boolean;
}

export type DiaSemana = 0 | 1 | 2 | 3 | 4 | 5 | 6; // 0 = domingo

export interface HorarioDTO {
  dia: DiaSemana;
  abre: string; // 'HH:MM'
  fecha: string; // 'HH:MM'
}

/** Filtro de rede de atendimento escolhido pelo usuário na interface. */
export type FiltroRede = 'todas' | 'publica' | 'privada';


/** GET /api/estabelecimentos/:cnes */
export interface EstabelecimentoDTO {
  cnes: string;
  /** CO_UNIDADE do CNES: município DATASUS (6 dígitos) + CNES; usado no link da ficha oficial. */
  codigoUnidade: string;
  nome: string;
  razaoSocial: string | null;
  categoria: CategoriaSlug;
  tipoUnidade: { codigo: number; descricao: string };
  municipio: { cd: string; nome: string };
  endereco: {
    logradouro: string | null;
    numero: string | null;
    complemento: string | null;
    bairro: string | null;
    cep: string | null;
  };
  telefone: string | null;
  email: string | null;
  natureza: Natureza;
  sempreAberto: boolean;
  turno: string | null;
  horarios: HorarioDTO[];
  servicos: { servico: string; classificacao: string | null; sus: boolean }[];
  atendimentos: { atendimento: string; sus: boolean }[];
  coordOk: boolean;
  /** Última atualização do cadastro pela unidade (DT_ATUALIZACAO do CNES). */
  atualizadoEm: string | null; // 'AAAA-MM-DD'
  lon: number;
  lat: number;
  competencia: string;
}

/** GET /api/estabelecimentos/proximos?lat=&lon=&categoria=&limite=20&raioKm=30 */
export interface ProximoDTO extends EstabelecimentoPontoProps {
  municipio: string;
  distanciaM: number; // em linha reta
  lon: number;
  lat: number;
  horarios: HorarioDTO[];
}

/** GET /api/estabelecimentos/tipos — tipos de unidade (TP_UNIDADE do CNES) presentes na carga. */
export interface TipoUnidadeDTO {
  codigo: number;
  descricao: string;
  categoria: CategoriaSlug;
  /** Estabelecimentos desse tipo em MG. */
  total: number;
}

/** Critério da pesquisa por tipo: indicador do município da unidade e faixa (min inclusivo, max exclusivo). ADR 0010. */
export interface PesquisaParamsDTO {
  tipo: number;
  criterio: IndicadorMunicipal;
  min: number | null;
  max: number | null;
  /** Recorte opcional (o mesmo dos filtros avançados). */
  macro: string | null;
  regiao: string | null;
}

/**
 * Propriedades de cada Feature em
 * GET /api/estabelecimentos/pesquisa?tipo=&criterio=&min=&max=&macro=&regiao= (GeoJSON FeatureCollection<Point>).
 * Ordem: valor do critério decrescente (sem dado por último), município e nome.
 */
export interface PesquisaPontoProps extends EstabelecimentoPontoProps {
  tipoUnidade: number;
  cdMunicipio: string;
  municipio: string;
  /** Valor do critério no município da unidade. */
  valor: number | null;
}

/** GET /api/estabelecimentos/busca?q=&limite=10 */
export interface BuscaItemDTO {
  cnes: string;
  nome: string;
  categoria: CategoriaSlug;
  natureza: Natureza;
  municipio: string;
  bairro: string | null;
}

export type TipoLugar = 'bairro' | 'rua' | 'endereco' | 'cidade' | 'local';

/** GET /api/lugares?q=&limite=5 — bairros, ruas e endereços de MG (geocodificador OSM, ADR 0008). */
export interface LugarDTO {
  nome: string;
  /** Contexto legível: rua, bairro e município, sem repetir o nome. */
  descricao: string;
  tipo: TipoLugar;
  lat: number;
  lon: number;
}

export type ModoRota = 'auto' | 'pedestre' | 'bicicleta';

/** GET /api/rota?de=lat,lon&para=lat,lon&modo=auto */
export interface RotaDTO {
  modo: ModoRota;
  distanciaM: number;
  duracaoS: number;
  geometria: { type: 'LineString'; coordinates: [number, number][] };
  passos: { instrucao: string; distanciaM: number; duracaoS: number }[];
}

/**
 * GET /api/caminhabilidade?lat=&lon=&raio=&ritmo=&calcada=0|1&luz=0|1&cadeira=0|1 (ADR 0014).
 * `raio` é o raio do "Perto de mim" em km; o tempo máximo sai de tempoMaximoCaminhadaMin(raio).
 */
export interface CaminhabilidadeDTO {
  tempoMaxS: number;
  criterios: CriteriosCaminhada;
  /** false quando o Valhalla não tem elevação: declividade fica nula. */
  elevacao: boolean;
  trechos: { type: 'FeatureCollection'; features: TrechoFeature[] };
  metricas: MetricasCaminhabilidadeDTO;
  /** Tempo a pé pela rede das unidades do universo dentro do tempo máximo, do mais perto ao mais longe. */
  unidades: TempoUnidadeDTO[];
}

export interface TempoUnidadeDTO {
  cnes: string;
  tempoS: number;
  distanciaM: number;
}

export interface TrechoFeature {
  type: 'Feature';
  geometry: { type: 'LineString'; coordinates: [number, number][] };
  properties: TrechoProps;
}

/** Um trecho de rua alcançado a pé, já cortado no tempo máximo. */
export interface TrechoProps {
  /** Tempo a pé desde a origem no início e no fim do trecho (s). */
  t0: number;
  t1: number;
  /** Comprimento (m). */
  m: number;
  /** Declividade em % (módulo), null sem elevação ou em trecho curto. */
  decl: number | null;
  declClasse: ClasseDeclividade | null;
  calcada: ClasseCalcada;
  superficie: ClasseSuperficie;
  iluminacao: ClasseIluminacao;
  lisura: ClasseLisura;
  /** Nome da via no OSM. */
  nome: string | null;
}

/** Extensões em metros de rua alcançável, por classe. */
export type ExtensaoPorClasse<K extends string> = Record<K, number>;

export interface MetricasCaminhabilidadeDTO {
  rede: {
    /** Extensão de rua alcançável (m). */
    extensaoM: number;
    /** Área alcançável (km², polígono da isócrona). */
    areaKm2: number | null;
    /** Área alcançável ÷ área do círculo andado em linha reta no mesmo tempo, a 5,1 km/h. */
    pedshed: number | null;
    /** Pontas compartilhadas por 3 ou mais trechos, por km² da área alcançável. */
    cruzamentosPorKm2: number | null;
  };
  declividade: {
    /** Média ponderada pelo comprimento (%), só trechos com dado. */
    mediaPct: number | null;
    maximaPct: number | null;
    porClasse: ExtensaoPorClasse<ClasseDeclividade>;
    semDadoM: number;
  };
  osm: {
    calcada: ExtensaoPorClasse<ClasseCalcada>;
    superficie: ExtensaoPorClasse<ClasseSuperficie>;
    iluminacao: ExtensaoPorClasse<ClasseIluminacao>;
    lisura: ExtensaoPorClasse<ClasseLisura>;
    escadasM: number;
    /** Pontos a até 5 m das ruas alcançadas. */
    travessias: { comFaixa: number; semaforo: number; semMarcacao: number; semInfo: number };
    guias: { rebaixada: number; alta: number };
    pisoTatil: { com: number; sem: number };
  };
  censo: EntornoAgregado;
}

/** Corpo de erro padrão. */
export interface ErroDTO {
  statusCode: number;
  message: string;
}

/** Linha de GET /api/acessos: acessos contados por dia (fuso de Brasília), origem, meio e campanha (ADR 0009). */
export interface AcessoDiarioDTO {
  dia: string; // 'AAAA-MM-DD'
  origem: string;
  meio: string;
  campanha: string;
  n: number;
}
