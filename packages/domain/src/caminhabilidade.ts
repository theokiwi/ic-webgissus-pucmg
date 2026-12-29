/**
 * Caminhabilidade no "Perto de mim" (ADR 0014): tempo máximo da caminhada, critérios do perfil a pé,
 * classes de declividade e agregação das faces de quadra do Censo 2022 (Entorno dos Domicílios).
 */

// ------------------------------------------------------------------ tempo máximo

/** Velocidade padrão do Valhalla a pé; converte o raio escolhido em tempo de caminhada. */
export const VELOCIDADE_REFERENCIA_KMH = 5.1;
/** Teto do tempo de caminhada, para raios grandes (decisão do autor). */
export const TETO_CAMINHADA_MIN = 20;

/** Tempo para andar o raio a 5,1 km/h, em minutos inteiros arredondados para cima, limitado a 20 min. */
export function tempoMaximoCaminhadaMin(raioKm: number): number {
  if (!Number.isFinite(raioKm) || raioKm <= 0) throw new RangeError(`raio inválido: ${raioKm}`);
  // Arredonda antes do ceil para 0,5 km / 5,1 km/h * 60 = 5,882… não virar 6,0000001 → 7 por erro de ponto flutuante.
  const minutos = Math.round(((raioKm / VELOCIDADE_REFERENCIA_KMH) * 60) * 1e6) / 1e6;
  return Math.min(TETO_CAMINHADA_MIN, Math.ceil(minutos));
}

// ------------------------------------------------------------------ critérios

/** Ritmos definidos pelo autor (ADR 0014): são os extremos e a referência do controle de velocidade. */
export type Ritmo = 'lento' | 'normal' | 'rapido';

export const RITMOS: Readonly<Record<Ritmo, { rotulo: string; kmh: number }>> = {
  lento: { rotulo: 'Lento', kmh: 3 },
  normal: { rotulo: 'Normal', kmh: 5.1 },
  rapido: { rotulo: 'Rápido', kmh: 6 },
};

export const LISTA_RITMOS: readonly Ritmo[] = ['lento', 'normal', 'rapido'];

/** Faixa do controle deslizante de velocidade (km/h): do ritmo lento ao rápido, de 0,1 em 0,1. */
export const VELOCIDADE_KMH = {
  min: RITMOS.lento.kmh,
  max: RITMOS.rapido.kmh,
  passo: 0.1,
  padrao: RITMOS.normal.kmh,
} as const;

/** Velocidade arredondada para 0,1 km/h; null fora da faixa. */
export function normalizarVelocidade(v: number): number | null {
  if (!Number.isFinite(v)) return null;
  const r = Math.round(v * 10) / 10;
  return r >= VELOCIDADE_KMH.min && r <= VELOCIDADE_KMH.max ? r : null;
}

/**
 * Velocidade de `vel` (km/h) ou, nos links anteriores ao controle deslizante, de `ritmo` (lento | normal | rapido).
 * Nenhum dos dois: a padrão. Valor inválido: null.
 */
export function lerVelocidade(vel: string | null | undefined, ritmo: string | null | undefined): number | null {
  if (vel) return normalizarVelocidade(Number(vel));
  if (!ritmo) return VELOCIDADE_KMH.padrao;
  return (LISTA_RITMOS as readonly string[]).includes(ritmo) ? RITMOS[ritmo as Ritmo].kmh : null;
}

/** Critérios da caminhada; cada um vira um parâmetro real do perfil a pé do Valhalla. */
export interface CriteriosCaminhada {
  /** Velocidade a pé (km/h), dentro de VELOCIDADE_KMH. */
  velocidadeKmh: number;
  /** Preferir calçadas e vias de pedestre. */
  calcada: boolean;
  /** Preferir ruas iluminadas. */
  iluminacao: boolean;
  /** Perfil de cadeira de rodas: evita escadas e trechos acima da declividade máxima. */
  cadeiraDeRodas: boolean;
}

export const CRITERIOS_CAMINHADA_PADRAO: Readonly<CriteriosCaminhada> = {
  velocidadeKmh: VELOCIDADE_KMH.padrao,
  calcada: false,
  iluminacao: false,
  cadeiraDeRodas: false,
};

// ------------------------------------------------------------------ declividade

/** Rampa máxima da NBR 9050 (%): limite para cadeira de rodas. */
export const DECLIVIDADE_MAX_CADEIRA = 8.33;

export type ClasseDeclividade = 'plana' | 'nbr' | 'ingreme' | 'muito_ingreme';

/** Classes pelo módulo da inclinação (%); `ate` é inclusivo. */
export const CLASSES_DECLIVIDADE: readonly { classe: ClasseDeclividade; ate: number; rotulo: string }[] = [
  { classe: 'plana', ate: 5, rotulo: 'Até 5% (plana)' },
  { classe: 'nbr', ate: DECLIVIDADE_MAX_CADEIRA, rotulo: '5% a 8,33% (limite de rampa da NBR 9050)' },
  { classe: 'ingreme', ate: 15, rotulo: '8,33% a 15% (íngreme)' },
  { classe: 'muito_ingreme', ate: Number.POSITIVE_INFINITY, rotulo: 'Acima de 15% (muito íngreme)' },
];

/** Classe da declividade; null quando não há dado (sem elevação ou trecho curto demais). */
export function classificarDeclividade(pct: number | null): ClasseDeclividade | null {
  if (pct === null || !Number.isFinite(pct)) return null;
  const m = Math.abs(pct);
  return CLASSES_DECLIVIDADE.find((c) => m <= c.ate)!.classe;
}

// ------------------------------------------------------------------ atributos OSM (classes gravadas pelo ETL)

/** Calçada do trecho (pipelines/etl/caminhabilidade_regras.py). */
export type ClasseCalcada = 'via_pedestre' | 'com_calcada' | 'sem_calcada' | 'sem_info';
export type ClasseSuperficie = 'pavimentada' | 'nao_pavimentada' | 'sem_info';
export type ClasseIluminacao = 'com' | 'sem' | 'sem_info';
export type ClasseLisura = 'boa' | 'regular' | 'ruim' | 'sem_info';

export const ROTULOS_CALCADA: Readonly<Record<ClasseCalcada, string>> = {
  via_pedestre: 'Via de pedestre',
  com_calcada: 'Com calçada',
  sem_calcada: 'Sem calçada',
  sem_info: 'Sem informação',
};
export const ROTULOS_SUPERFICIE: Readonly<Record<ClasseSuperficie, string>> = {
  pavimentada: 'Pavimentada',
  nao_pavimentada: 'Não pavimentada',
  sem_info: 'Sem informação',
};
export const ROTULOS_ILUMINACAO: Readonly<Record<ClasseIluminacao, string>> = {
  com: 'Iluminada',
  sem: 'Sem iluminação',
  sem_info: 'Sem informação',
};
export const ROTULOS_LISURA: Readonly<Record<ClasseLisura, string>> = {
  boa: 'Boa',
  regular: 'Regular',
  ruim: 'Ruim',
  sem_info: 'Sem informação',
};

// ------------------------------------------------------------------ Censo 2022: faces de quadra

/** Contagem de faces com sim / não / não declarado. */
export interface SimNao {
  sim: number;
  nao: number;
  nd: number;
}

/** Faces de quadra de um setor (Agregados_por_setores_entorno_faces, V05400–V05434). */
export interface FacesEntorno {
  faces: number;
  /** Circulação da via: caminhão/ônibus, carro/van, só pedestre/bicicleta/moto, aquavia; saltado = não observado. */
  circulacao: { pesada: number; leve: number; pedestre: number; aquavia: number; saltado: number };
  pavimentacao: SimNao;
  bueiro: SimNao;
  iluminacao: SimNao;
  pontoOnibus: SimNao;
  viaBicicleta: SimNao;
  calcada: SimNao;
  /** Só levantado nas faces com calçada: sim + não = calcada.sim. */
  obstaculo: SimNao;
  /** Só levantado nas faces com calçada: sim + não = calcada.sim. */
  rampa: SimNao;
  arborizacao: { nenhuma: number; de1a2: number; de3a4: number; cincoOuMais: number; saltado: number };
}

export type ItemEntorno =
  | 'calcada'
  | 'obstaculo'
  | 'rampa'
  | 'iluminacao'
  | 'pavimentacao'
  | 'pontoOnibus'
  | 'viaBicicleta'
  | 'bueiro';

export const ITENS_ENTORNO: readonly { item: ItemEntorno; rotulo: string; base: string }[] = [
  { item: 'calcada', rotulo: 'Com calçada', base: 'faces de quadra' },
  { item: 'obstaculo', rotulo: 'Obstáculo na calçada', base: 'faces com calçada' },
  { item: 'rampa', rotulo: 'Rampa para cadeirante', base: 'faces com calçada' },
  { item: 'iluminacao', rotulo: 'Iluminação pública', base: 'faces de quadra' },
  { item: 'pavimentacao', rotulo: 'Via pavimentada', base: 'faces de quadra' },
  { item: 'pontoOnibus', rotulo: 'Ponto de ônibus', base: 'faces de quadra' },
  { item: 'viaBicicleta', rotulo: 'Via sinalizada para bicicleta', base: 'faces de quadra' },
  { item: 'bueiro', rotulo: 'Bueiro', base: 'faces de quadra' },
];

/** Itens cujo "não declarado" do IBGE inclui as faces sem calçada (não se aplica), e não falta de resposta. */
const SO_COM_CALCADA: ReadonlySet<ItemEntorno> = new Set(['obstaculo', 'rampa']);

export interface MetricaEntorno {
  /** sim ÷ (sim + não), ponderado; null sem faces declaradas. */
  pct: number | null;
  /** Fração das faces sem resposta (não declarado); null onde o "não declarado" é "não se aplica". */
  semInformacao: number | null;
}

export interface EntornoAgregado {
  /** Fração do peso (comprimento alcançável) em setores com Entorno. 0 = nenhum dado do Censo. */
  cobertura: number;
  /** Setores com Entorno que entraram na conta. */
  setores: number;
  /** Faces de quadra ponderadas pelo peso de cada setor (ordem de grandeza da amostra). */
  facesPonderadas: number;
  itens: Record<ItemEntorno, MetricaEntorno>;
  /** % de faces com pelo menos 1 árvore e a distribuição das 4 classes (sobre as observadas). */
  arborizacao: { comArvore: number | null; nenhuma: number | null; de1a2: number | null; de3a4: number | null; cincoOuMais: number | null };
  /** Distribuição da circulação da via (sobre as observadas). */
  circulacao: { pesada: number | null; leve: number | null; pedestre: number | null; aquavia: number | null };
}

/** Setor que as ruas alcançáveis atravessam: peso = comprimento alcançável dentro dele (m). */
export interface SetorPonderado {
  peso: number;
  /** null quando o setor não tem Entorno (em geral, rural). */
  faces: FacesEntorno | null;
}

const razao = (num: number, den: number): number | null => (den > 0 ? num / den : null);

/**
 * Agrega as faces dos setores alcançados (decisão do autor, ADR 0014): soma as faces de cada setor
 * multiplicadas pela fração do comprimento alcançável que cai nele, e o percentual de cada item é
 * sim ÷ (sim + não) sobre essas somas. Não declarado fica de fora do denominador.
 */
export function agregarEntorno(setores: readonly SetorPonderado[]): EntornoAgregado {
  const validos = setores.filter((s) => s.peso > 0 && Number.isFinite(s.peso));
  const pesoTotal = validos.reduce((a, s) => a + s.peso, 0);
  const comDado = validos.filter((s): s is SetorPonderado & { faces: FacesEntorno } => s.faces !== null && s.faces.faces > 0);
  const pesoComDado = comDado.reduce((a, s) => a + s.peso, 0);
  // Fração de cada setor no comprimento total: escala irrelevante para os percentuais.
  const w = (s: SetorPonderado) => s.peso / (pesoTotal || 1);
  const soma = (f: (x: FacesEntorno) => number) => comDado.reduce((a, s) => a + w(s) * f(s.faces), 0);

  const itens = {} as Record<ItemEntorno, MetricaEntorno>;
  for (const { item } of ITENS_ENTORNO) {
    const sim = soma((x) => x[item].sim);
    const nao = soma((x) => x[item].nao);
    const nd = soma((x) => x[item].nd);
    itens[item] = {
      pct: razao(sim, sim + nao),
      semInformacao: SO_COM_CALCADA.has(item) ? null : (razao(nd, sim + nao + nd) ?? null),
    };
  }

  const a = {
    nenhuma: soma((x) => x.arborizacao.nenhuma),
    de1a2: soma((x) => x.arborizacao.de1a2),
    de3a4: soma((x) => x.arborizacao.de3a4),
    cincoOuMais: soma((x) => x.arborizacao.cincoOuMais),
  };
  const aObs = a.nenhuma + a.de1a2 + a.de3a4 + a.cincoOuMais;
  const c = {
    pesada: soma((x) => x.circulacao.pesada),
    leve: soma((x) => x.circulacao.leve),
    pedestre: soma((x) => x.circulacao.pedestre),
    aquavia: soma((x) => x.circulacao.aquavia),
  };
  const cObs = c.pesada + c.leve + c.pedestre + c.aquavia;

  return {
    cobertura: pesoTotal > 0 ? pesoComDado / pesoTotal : 0,
    setores: comDado.length,
    facesPonderadas: soma((x) => x.faces),
    itens,
    arborizacao: {
      comArvore: razao(a.de1a2 + a.de3a4 + a.cincoOuMais, aObs),
      nenhuma: razao(a.nenhuma, aObs),
      de1a2: razao(a.de1a2, aObs),
      de3a4: razao(a.de3a4, aObs),
      cincoOuMais: razao(a.cincoOuMais, aObs),
    },
    circulacao: {
      pesada: razao(c.pesada, cObs),
      leve: razao(c.leve, cObs),
      pedestre: razao(c.pedestre, cObs),
      aquavia: razao(c.aquavia, cObs),
    },
  };
}
