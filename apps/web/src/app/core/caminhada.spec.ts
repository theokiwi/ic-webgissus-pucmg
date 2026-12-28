import type { TrechoProps } from '@webgissus/domain';
import { corDoTempo, corDoTrecho, CORES_CALCADA, CORES_DECLIVIDADE, legendaRuas, RAMPA_TEMPO, SEM_DADO } from './caminhada';

const props: TrechoProps = {
  t0: 0,
  t1: 60,
  m: 80,
  decl: 9,
  declClasse: 'ingreme',
  calcada: 'com_calcada',
  superficie: 'pavimentada',
  iluminacao: 'sem_info',
  lisura: 'sem_info',
  nome: null,
};

describe('corDoTempo', () => {
  it('pontas da rampa e limites', () => {
    expect(corDoTempo(0)).toBe(RAMPA_TEMPO[0]);
    expect(corDoTempo(1)).toBe(RAMPA_TEMPO[RAMPA_TEMPO.length - 1]);
    expect(corDoTempo(-1)).toBe(RAMPA_TEMPO[0]);
    expect(corDoTempo(2)).toBe(RAMPA_TEMPO[RAMPA_TEMPO.length - 1]);
    expect(corDoTempo(0.5)).toMatch(/^#[0-9a-f]{6}$/);
  });
});

describe('corDoTrecho', () => {
  it('cada modo lê a sua propriedade', () => {
    expect(corDoTrecho(props, 'declividade', 600)).toBe(CORES_DECLIVIDADE.ingreme);
    expect(corDoTrecho(props, 'calcada', 600)).toBe(CORES_CALCADA.com_calcada);
    expect(corDoTrecho(props, 'iluminacao', 600)).toBe(SEM_DADO);
    expect(corDoTrecho({ ...props, declClasse: null }, 'declividade', 600)).toBe(SEM_DADO);
    expect(corDoTrecho({ ...props, t0: 600, t1: 600 }, 'tempo', 600)).toBe(RAMPA_TEMPO[RAMPA_TEMPO.length - 1]);
  });
});

describe('legendaRuas', () => {
  it('declividade tem as 4 classes e o "sem dado"', () => {
    expect(legendaRuas('declividade')).toHaveLength(5);
    expect(legendaRuas('calcada').map((i) => i.rotulo)).toContain('Sem calçada');
  });
});
