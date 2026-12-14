import { describe, expect, it } from 'vitest';
import {
  contarEmocoes,
  escreverFiltro,
  FILTRO_PADRAO,
  lerFiltro,
  mediaPolaridade,
  POLOS_EMOCAO,
  postsParaCsv,
  separarTermos,
  type PostSentimentoDTO,
} from './sentimentos.js';

const POST: PostSentimentoDTO = {
  rede: 'mastodon',
  url: 'https://bolha.us/@a/1',
  autor: '@a@bolha.us',
  texto: 'UPA de Betim, "lotada"; 6 horas\nesperando',
  criadoEm: '2026-12-13T10:00:00.000Z',
  polaridade: -0.5,
  classe: 'negativo',
  emocoes: { introspeccao: -1, temperamento: 0.5, atitude: 0, sensibilidade: -0.2 },
  tipoPosicao: 'municipio',
  cdMunicipio: '3106705',
  nomeMunicipio: 'Betim',
  cnes: null,
  nomeUnidade: null,
  termos: ['UPA'],
  lon: -44.2,
  lat: -19.97,
};

describe('mediaPolaridade (P4)', () => {
  it('só com pelo menos 5 posts', () => {
    expect(mediaPolaridade(2, 4)).toBeNull();
    expect(mediaPolaridade(2, 5)).toBeCloseTo(0.4);
  });
});

describe('filtro na URL', () => {
  it('ida e volta', () => {
    const f = { ...FILTRO_PADRAO, e: '3106200', termos: ['UPA', 'fila'], redes: ['youtube' as const], dias: 3 };
    expect(lerFiltro(escreverFiltro(f))).toEqual(f);
  });

  it('centro arredondado a ~100 m e raio fora da lista volta a 10 km', () => {
    const q = escreverFiltro({ ...FILTRO_PADRAO, lat: -19.91234, lon: -43.94567, raio: 25 });
    expect(q.get('lat')).toBe('-19.912');
    expect(lerFiltro(new URLSearchParams('lat=-19.9&lon=-43.9&raio=7')).raio).toBe(10);
  });

  it('ignora valores inválidos', () => {
    const f = lerFiltro(new URLSearchParams('e=3506200&redes=x,tiktok&dias=30&lat=abc&lon=1'));
    expect(f).toEqual(FILTRO_PADRAO);
  });

  it('padrão não polui o link', () => {
    expect(escreverFiltro(FILTRO_PADRAO).toString()).toBe('');
  });
});

describe('separarTermos', () => {
  it('limpa, tira repetidos e limita', () => {
    expect(separarTermos(' UPA , upa,  fila  do SUS ,x,a,b1,c2,d3,e4')).toEqual(['UPA', 'fila do SUS', 'b1', 'c2', 'd3']);
  });
});

describe('contarEmocoes', () => {
  it('conta o polo do sinal de cada eixo', () => {
    const c = contarEmocoes([POST, { emocoes: null }, { emocoes: { ...POST.emocoes!, atitude: 0.3 } }]);
    expect(c).toMatchObject({ tristeza: 2, calma: 2, agrado: 1, medo: 2, alegria: 0, raiva: 0 });
    expect(Object.keys(c)).toEqual([...POLOS_EMOCAO]);
  });
});

describe('postsParaCsv', () => {
  it('cabeçalho, BOM e escape de aspas, vírgula, ponto e vírgula e quebra de linha', () => {
    const csv = postsParaCsv([POST]);
    expect(csv.startsWith('﻿rede,criado_em,classe')).toBe(true);
    const linhas = csv.trimEnd().split('\r\n');
    expect(linhas).toHaveLength(2);
    expect(linhas[1]).toContain('"UPA de Betim, ""lotada""; 6 horas\nesperando"');
    expect(linhas[1]).toContain(',Betim,3106705,,,-19.97,-44.2,UPA,-1,0.5,0,-0.2,');
  });
});
