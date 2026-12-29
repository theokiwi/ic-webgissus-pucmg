import { BadRequestException } from '@nestjs/common';
import {
  parseBusca,
  parseCaminhabilidade,
  parseCategoria,
  parseDigitos,
  parseLugares,
  parsePesquisa,
  parseParLatLon,
  parseProximos,
  parseRota,
} from './params.js';

describe('parseDigitos', () => {
  it('aceita só n dígitos', () => {
    expect(parseDigitos('3106200', 7, 'cd')).toBe('3106200');
    for (const ruim of ['', undefined, '310620', '31062000', '31062a0', ' 3106200'])
      expect(() => parseDigitos(ruim, 7, 'cd')).toThrow(BadRequestException);
  });
});

describe('parseCategoria', () => {
  it('lê slugs do JSON compartilhado', () => {
    expect(parseCategoria('hospital')).toBe('hospital');
    expect(parseCategoria(undefined)).toBeNull();
    expect(() => parseCategoria('xyz')).toThrow(BadRequestException);
  });
});

describe('parseParLatLon', () => {
  it('lê lat,lon', () => {
    expect(parseParLatLon('-19.9,-43.9', 'de')).toEqual({ lat: -19.9, lon: -43.9 });
  });
  it.each(['', '1', '-19.9,', ',-43.9', 'a,b', '-19.9,-43.9,1', '0,0', '-19.9,-60'])(
    'rejeita %j',
    (v) => {
      expect(() => parseParLatLon(v, 'de')).toThrow(BadRequestException);
    },
  );
});

describe('parseProximos', () => {
  const ok = { lat: '-19.9', lon: '-43.9' };
  it('aplica padrões', () => {
    expect(parseProximos(ok)).toEqual({ lat: -19.9, lon: -43.9, categoria: null, limite: 20, raioKm: 30 });
  });
  it('aceita valores no teto e raio em metros (0.5 km)', () => {
    expect(parseProximos({ ...ok, limite: '500', raioKm: '100', categoria: 'farmacia' })).toMatchObject({
      limite: 500,
      raioKm: 100,
      categoria: 'farmacia',
    });
    expect(parseProximos({ ...ok, raioKm: '0.5' }).raioKm).toBe(0.5);
  });
  it.each([
    { lat: '-19.9' },
    { lat: 'x', lon: '-43.9' },
    { lat: '-10', lon: '-43.9' },
    { lat: '-19.9', lon: '-38' },
    { ...ok, limite: '501' },
    { ...ok, limite: '0' },
    { ...ok, limite: '1.5' },
    { ...ok, raioKm: '101' },
    { ...ok, raioKm: '0' },
    { ...ok, categoria: 'nada' },
  ])('rejeita %j', (q) => {
    expect(() => parseProximos(q)).toThrow(BadRequestException);
  });
});

describe('parseBusca', () => {
  it('exige 3 caracteres e aplica padrão', () => {
    expect(parseBusca({ q: ' sau ' })).toEqual({ q: 'sau', limite: 10 });
    expect(() => parseBusca({ q: 'sa' })).toThrow(BadRequestException);
    expect(() => parseBusca({})).toThrow(BadRequestException);
  });
});

describe('parseLugares', () => {
  it('apara o termo, usa limite 5 e corta textos longos', () => {
    expect(parseLugares({ q: ' savassi ' })).toEqual({ q: 'savassi', limite: 5 });
    expect(parseLugares({ q: 'x'.repeat(300) }).q).toHaveLength(100);
  });

  it('rejeita termo curto e limite acima de 10', () => {
    expect(() => parseLugares({ q: 'sa' })).toThrow(BadRequestException);
    expect(() => parseLugares({ q: 'savassi', limite: '11' })).toThrow(BadRequestException);
  });
});

describe('parseRota', () => {
  it('modo padrão auto', () => {
    expect(parseRota({ de: '-19.9,-43.9', para: '-19.8,-43.8' })).toMatchObject({ modo: 'auto' });
  });
  it('rejeita modo inválido', () => {
    expect(() => parseRota({ de: '-19.9,-43.9', para: '-19.8,-43.8', modo: 'x' })).toThrow(
      BadRequestException,
    );
  });
});

describe('parsePesquisa', () => {
  const ok = { tipo: '1', criterio: 'densidade' };

  it('faixa e recorte opcionais', () => {
    expect(parsePesquisa(ok)).toEqual({ tipo: 1, criterio: 'densidade', min: null, max: null, macro: null, regiao: null });
    expect(parsePesquisa({ ...ok, min: '10.5', max: '', macro: '3101', regiao: '31001' })).toEqual({
      tipo: 1, criterio: 'densidade', min: 10.5, max: null, macro: '3101', regiao: '31001',
    });
  });

  it.each([
    {},
    { criterio: 'densidade' },
    { ...ok, tipo: 'x' },
    { ...ok, tipo: '0' },
    { ...ok, tipo: '100' },
    { ...ok, tipo: '1.5' },
    { tipo: '1' },
    { ...ok, criterio: 'area' },
    { ...ok, criterio: 'toString' },
    { ...ok, min: 'abc' },
    { ...ok, min: '5', max: '5' },
    { ...ok, min: '6', max: '5' },
    { ...ok, macro: '31' },
  ])('rejeita %j', (q) => {
    expect(() => parsePesquisa(q)).toThrow(BadRequestException);
  });
});
describe('parseCaminhabilidade', () => {
  const base = { lat: '-19.92', lon: '-43.94', raio: '1' };

  it('padrão: ritmo normal, sem preferências', () => {
    expect(parseCaminhabilidade(base)).toEqual({
      lat: -19.92,
      lon: -43.94,
      raioKm: 1,
      criterios: { velocidadeKmh: 5.1, calcada: false, iluminacao: false, cadeiraDeRodas: false },
    });
  });

  it('lê a velocidade (ou o ritmo dos links antigos) e as três opções 0/1', () => {
    expect(parseCaminhabilidade({ ...base, ritmo: 'lento', calcada: '1', luz: '1', cadeira: '1' }).criterios).toEqual({
      velocidadeKmh: 3,
      calcada: true,
      iluminacao: true,
      cadeiraDeRodas: true,
    });
  });

  it.each([
    { raio: undefined },
    { raio: '0' },
    { raio: '101' },
    { ritmo: 'corrida' },
    { vel: '2.9' },
    { vel: 'abc' },
    { calcada: 'sim' },
    { lat: '0' },
  ])('rejeita %j', (extra) => {
    expect(() => parseCaminhabilidade({ ...base, ...extra })).toThrow(BadRequestException);
  });
});
