import {
  classificarDeclividade,
  type ClasseCalcada,
  type ClasseDeclividade,
  type ClasseIluminacao,
  type ClasseLisura,
  type ClasseSuperficie,
  type ExtensaoPorClasse,
  type MetricasCaminhabilidadeDTO,
} from '@webgissus/domain';
import { contarCruzamentos, type Trecho } from './trechos.js';

/** Atributos da via do OSM que o trecho percorre (null = nenhuma via a até 2 m). */
export interface AtributosOsm {
  calcada: ClasseCalcada;
  superficie: ClasseSuperficie;
  iluminacao: ClasseIluminacao;
  lisura: ClasseLisura;
  escada: boolean;
  nome: string | null;
}

export interface TrechoEnriquecido extends Trecho {
  decl: number | null;
  osm: AtributosOsm | null;
  setor: string | null;
}

export interface PontoPedestre {
  travessia: 'com_faixa' | 'semaforo' | 'sem_marcacao' | 'sem_info' | null;
  guia: 'rebaixada' | 'alta' | null;
  pisoTatil: boolean | null;
}

export const SEM_OSM: AtributosOsm = {
  calcada: 'sem_info',
  superficie: 'sem_info',
  iluminacao: 'sem_info',
  lisura: 'sem_info',
  escada: false,
  nome: null,
};

function zeros<K extends string>(chaves: readonly K[]): ExtensaoPorClasse<K> {
  return Object.fromEntries(chaves.map((k) => [k, 0])) as ExtensaoPorClasse<K>;
}

const arred = (v: number, casas = 0) => Math.round(v * 10 ** casas) / 10 ** casas;

/** Extensão, área, pedshed ratio e densidade de cruzamentos (ADR 0014). */
export function metricasRede(
  trechos: readonly Trecho[],
  areaKm2: number | null,
  velocidadeKmh: number,
  tempoMaxS: number,
): MetricasCaminhabilidadeDTO['rede'] {
  const extensaoM = trechos.reduce((a, t) => a + t.m, 0);
  // Círculo andado em linha reta no mesmo tempo e no mesmo ritmo.
  const raioKm = (velocidadeKmh * tempoMaxS) / 3600;
  const circulo = Math.PI * raioKm ** 2;
  return {
    extensaoM: arred(extensaoM),
    areaKm2: areaKm2 === null ? null : arred(areaKm2, 3),
    pedshed: areaKm2 === null || circulo <= 0 ? null : arred(areaKm2 / circulo, 3),
    cruzamentosPorKm2: areaKm2 ? arred(contarCruzamentos(trechos) / areaKm2, 1) : null,
  };
}

export function metricasDeclividade(trechos: readonly TrechoEnriquecido[]): MetricasCaminhabilidadeDTO['declividade'] {
  const porClasse = zeros<ClasseDeclividade>(['plana', 'nbr', 'ingreme', 'muito_ingreme']);
  let semDadoM = 0;
  let soma = 0;
  let pesoComDado = 0;
  let maxima: number | null = null;
  for (const t of trechos) {
    const c = classificarDeclividade(t.decl);
    if (c === null || t.decl === null) {
      semDadoM += t.m;
      continue;
    }
    porClasse[c] += t.m;
    soma += t.decl * t.m;
    pesoComDado += t.m;
    maxima = Math.max(maxima ?? 0, t.decl);
  }
  for (const k of Object.keys(porClasse) as ClasseDeclividade[]) porClasse[k] = arred(porClasse[k]);
  return {
    mediaPct: pesoComDado > 0 ? arred(soma / pesoComDado, 1) : null,
    maximaPct: maxima === null ? null : arred(maxima, 1),
    porClasse,
    semDadoM: arred(semDadoM),
  };
}

export function metricasOsm(
  trechos: readonly TrechoEnriquecido[],
  pontos: readonly PontoPedestre[],
): MetricasCaminhabilidadeDTO['osm'] {
  const calcada = zeros<ClasseCalcada>(['via_pedestre', 'com_calcada', 'sem_calcada', 'sem_info']);
  const superficie = zeros<ClasseSuperficie>(['pavimentada', 'nao_pavimentada', 'sem_info']);
  const iluminacao = zeros<ClasseIluminacao>(['com', 'sem', 'sem_info']);
  const lisura = zeros<ClasseLisura>(['boa', 'regular', 'ruim', 'sem_info']);
  let escadasM = 0;
  for (const t of trechos) {
    const o = t.osm ?? SEM_OSM;
    calcada[o.calcada] += t.m;
    superficie[o.superficie] += t.m;
    iluminacao[o.iluminacao] += t.m;
    lisura[o.lisura] += t.m;
    if (o.escada) escadasM += t.m;
  }
  const arredTudo = <K extends string>(r: ExtensaoPorClasse<K>) => {
    for (const k of Object.keys(r) as K[]) r[k] = arred(r[k]);
    return r;
  };
  const travessias = { comFaixa: 0, semaforo: 0, semMarcacao: 0, semInfo: 0 };
  const guias = { rebaixada: 0, alta: 0 };
  const pisoTatil = { com: 0, sem: 0 };
  for (const p of pontos) {
    if (p.travessia === 'com_faixa') travessias.comFaixa++;
    else if (p.travessia === 'semaforo') travessias.semaforo++;
    else if (p.travessia === 'sem_marcacao') travessias.semMarcacao++;
    else if (p.travessia === 'sem_info') travessias.semInfo++;
    if (p.guia) guias[p.guia]++;
    if (p.pisoTatil === true) pisoTatil.com++;
    else if (p.pisoTatil === false) pisoTatil.sem++;
  }
  return {
    calcada: arredTudo(calcada),
    superficie: arredTudo(superficie),
    iluminacao: arredTudo(iluminacao),
    lisura: arredTudo(lisura),
    escadasM: arred(escadasM),
    travessias,
    guias,
    pisoTatil,
  };
}

/** Comprimento alcançável dentro de cada setor (o peso do setor na agregação do Censo). */
export function pesosPorSetor(trechos: readonly TrechoEnriquecido[]): Map<string | null, number> {
  const pesos = new Map<string | null, number>();
  for (const t of trechos) pesos.set(t.setor, (pesos.get(t.setor) ?? 0) + t.m);
  return pesos;
}
