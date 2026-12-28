import { metricasDeclividade, metricasOsm, metricasRede, pesosPorSetor, SEM_OSM, type TrechoEnriquecido } from './metricas.js';
import type { Coord } from './trechos.js';

const trecho = (m: number, extra: Partial<TrechoEnriquecido> = {}, coords: Coord[] = [[0, 0], [0, 0.001]]): TrechoEnriquecido => ({
  coords,
  t0: 0,
  t1: 10,
  m,
  decl: null,
  osm: null,
  setor: null,
  ...extra,
});

describe('metricasRede', () => {
  it('pedshed = área alcançada / círculo andado no mesmo ritmo e tempo', () => {
    // 6 km/h por 600 s = 1 km de raio → círculo de π km².
    const r = metricasRede([trecho(400), trecho(600)], Math.PI / 2, 6, 600);
    expect(r).toMatchObject({ extensaoM: 1000, areaKm2: 1.571, pedshed: 0.5 });
  });

  it('cruzamentos: pontas compartilhadas por 3 ou mais trechos, por km²', () => {
    const o: Coord = [0, 0];
    const estrela = [[0, 0.001], [0.001, 0], [0, -0.001]].map((p) => trecho(100, {}, [o, p as Coord]));
    expect(metricasRede(estrela, 0.5, 5.1, 600).cruzamentosPorKm2).toBe(2);
  });

  it('sem a área da isócrona, área, pedshed e cruzamentos ficam nulos', () => {
    expect(metricasRede([trecho(10)], null, 5.1, 600)).toEqual({
      extensaoM: 10,
      areaKm2: null,
      pedshed: null,
      cruzamentosPorKm2: null,
    });
  });
});

describe('metricasDeclividade', () => {
  it('média ponderada pela extensão, máxima e extensão por classe', () => {
    const r = metricasDeclividade([trecho(100, { decl: 2 }), trecho(300, { decl: 10 }), trecho(50, { decl: null })]);
    expect(r).toEqual({
      mediaPct: 8,
      maximaPct: 10,
      porClasse: { plana: 100, nbr: 0, ingreme: 300, muito_ingreme: 0 },
      semDadoM: 50,
    });
  });

  it('sem nenhuma declividade, média e máxima nulas', () => {
    expect(metricasDeclividade([trecho(20)])).toMatchObject({ mediaPct: null, maximaPct: null, semDadoM: 20 });
  });
});

describe('metricasOsm', () => {
  it('soma extensão por classe (sem via casada = sem_info) e conta os pontos', () => {
    const r = metricasOsm(
      [
        trecho(100, { osm: { ...SEM_OSM, calcada: 'com_calcada', iluminacao: 'com', superficie: 'pavimentada' } }),
        trecho(40, { osm: { ...SEM_OSM, calcada: 'via_pedestre', escada: true } }),
        trecho(60),
      ],
      [
        { travessia: 'com_faixa', guia: 'rebaixada', pisoTatil: true },
        { travessia: 'semaforo', guia: null, pisoTatil: false },
        { travessia: null, guia: 'alta', pisoTatil: null },
        { travessia: 'sem_info', guia: null, pisoTatil: null },
      ],
    );
    expect(r.calcada).toEqual({ via_pedestre: 40, com_calcada: 100, sem_calcada: 0, sem_info: 60 });
    expect(r.iluminacao).toEqual({ com: 100, sem: 0, sem_info: 100 });
    expect(r.superficie).toEqual({ pavimentada: 100, nao_pavimentada: 0, sem_info: 100 });
    expect(r.escadasM).toBe(40);
    expect(r.travessias).toEqual({ comFaixa: 1, semaforo: 1, semMarcacao: 0, semInfo: 1 });
    expect(r.guias).toEqual({ rebaixada: 1, alta: 1 });
    expect(r.pisoTatil).toEqual({ com: 1, sem: 1 });
  });
});

describe('pesosPorSetor', () => {
  it('extensão alcançável dentro de cada setor', () => {
    const p = pesosPorSetor([trecho(10, { setor: 'A' }), trecho(5, { setor: 'A' }), trecho(7, { setor: null })]);
    expect([...p]).toEqual([
      ['A', 15],
      [null, 7],
    ]);
  });
});
