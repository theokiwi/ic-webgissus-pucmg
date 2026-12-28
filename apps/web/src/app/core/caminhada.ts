import {
  CLASSES_DECLIVIDADE,
  ROTULOS_CALCADA,
  ROTULOS_ILUMINACAO,
  ROTULOS_SUPERFICIE,
  type ClasseCalcada,
  type ClasseDeclividade,
  type ClasseIluminacao,
  type ClasseSuperficie,
  type TrechoProps,
} from '@webgissus/domain';
import type { ItemLegenda } from '../shared/legenda.component';

/** Pelo que as ruas alcançáveis a pé são coloridas (ADR 0014). */
export type CorRuas = 'tempo' | 'declividade' | 'calcada' | 'iluminacao' | 'superficie';

export const CORES_RUAS: readonly { id: CorRuas; rotulo: string }[] = [
  { id: 'tempo', rotulo: 'Tempo a pé' },
  { id: 'declividade', rotulo: 'Declividade' },
  { id: 'calcada', rotulo: 'Calçada' },
  { id: 'iluminacao', rotulo: 'Iluminação' },
  { id: 'superficie', rotulo: 'Superfície' },
];

export function ehCorRuas(v: unknown): v is CorRuas {
  return CORES_RUAS.some((c) => c.id === v);
}

/** Degradê do tempo (viridis sem o amarelo final, que some no mapa-base claro): perto → longe. */
export const RAMPA_TEMPO = ['#35b779', '#1f9e89', '#26828e', '#31688e', '#3e4989', '#482878'] as const;

export const SEM_DADO = '#9e9e9e';

export const CORES_DECLIVIDADE: Readonly<Record<ClasseDeclividade, string>> = {
  plana: '#1a9850',
  nbr: '#fdd835',
  ingreme: '#fb8c00',
  muito_ingreme: '#d32f2f',
};
export const CORES_CALCADA: Readonly<Record<ClasseCalcada, string>> = {
  via_pedestre: '#1b9e77',
  com_calcada: '#7570b3',
  sem_calcada: '#d95f02',
  sem_info: SEM_DADO,
};
export const CORES_ILUMINACAO: Readonly<Record<ClasseIluminacao, string>> = {
  com: '#f9a825',
  sem: '#263238',
  sem_info: SEM_DADO,
};
export const CORES_SUPERFICIE: Readonly<Record<ClasseSuperficie, string>> = {
  pavimentada: '#5e35b1',
  nao_pavimentada: '#a1887f',
  sem_info: SEM_DADO,
};

function hexParaRgb(h: string): [number, number, number] {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const hex2 = (v: number) => Math.round(v).toString(16).padStart(2, '0');

/** Cor da rampa do tempo na fração `f` (0 = origem, 1 = tempo máximo), interpolada em RGB. */
export function corDoTempo(f: number): string {
  const x = Math.min(1, Math.max(0, Number.isFinite(f) ? f : 0)) * (RAMPA_TEMPO.length - 1);
  const i = Math.min(RAMPA_TEMPO.length - 2, Math.floor(x));
  const r = x - i;
  const a = hexParaRgb(RAMPA_TEMPO[i]);
  const b = hexParaRgb(RAMPA_TEMPO[i + 1]);
  return `#${hex2(a[0] + (b[0] - a[0]) * r)}${hex2(a[1] + (b[1] - a[1]) * r)}${hex2(a[2] + (b[2] - a[2]) * r)}`;
}

/** Cor do trecho no modo escolhido; o tempo usa o meio do trecho. */
export function corDoTrecho(p: TrechoProps, modo: CorRuas, tempoMaxS: number): string {
  switch (modo) {
    case 'tempo':
      return corDoTempo(tempoMaxS > 0 ? (p.t0 + p.t1) / 2 / tempoMaxS : 0);
    case 'declividade':
      return p.declClasse ? CORES_DECLIVIDADE[p.declClasse] : SEM_DADO;
    case 'calcada':
      return CORES_CALCADA[p.calcada];
    case 'iluminacao':
      return CORES_ILUMINACAO[p.iluminacao];
    case 'superficie':
      return CORES_SUPERFICIE[p.superficie];
  }
}

/** Gradiente CSS da legenda do tempo. */
export const GRADIENTE_TEMPO = `linear-gradient(to right, ${RAMPA_TEMPO.join(', ')})`;

/** Itens da legenda dos modos por classe (o tempo usa o gradiente). */
export function legendaRuas(modo: Exclude<CorRuas, 'tempo'>): ItemLegenda[] {
  switch (modo) {
    case 'declividade':
      return [
        ...CLASSES_DECLIVIDADE.map((c) => ({ cor: CORES_DECLIVIDADE[c.classe], rotulo: c.rotulo })),
        { cor: SEM_DADO, rotulo: 'Sem dado (trecho curto ou sem elevação)' },
      ];
    case 'calcada':
      return (Object.keys(CORES_CALCADA) as ClasseCalcada[]).map((k) => ({ cor: CORES_CALCADA[k], rotulo: ROTULOS_CALCADA[k] }));
    case 'iluminacao':
      return (Object.keys(CORES_ILUMINACAO) as ClasseIluminacao[]).map((k) => ({
        cor: CORES_ILUMINACAO[k],
        rotulo: ROTULOS_ILUMINACAO[k],
      }));
    case 'superficie':
      return (Object.keys(CORES_SUPERFICIE) as ClasseSuperficie[]).map((k) => ({
        cor: CORES_SUPERFICIE[k],
        rotulo: ROTULOS_SUPERFICIE[k],
      }));
  }
}

/** Trecho pronto para o mapa: geometria e a cor já calculada. */
export interface TrechoNoMapa {
  coords: [number, number][];
  cor: string;
}
