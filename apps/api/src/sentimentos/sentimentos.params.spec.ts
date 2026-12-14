import { BadRequestException } from '@nestjs/common';
import { FONTES_SENTIMENTO } from '@webgissus/domain';
import { normalizarTermo, parseFiltroMunicipios, parseFiltroPosts, parseRedes, parseTermos } from './sentimentos.params.js';

describe('parâmetros de sentimentos', () => {
  it('padrões: todas as redes, 7 dias, sem lugar nem termos', () => {
    expect(parseFiltroPosts({})).toEqual({ municipio: null, centro: null, termos: [], redes: [...FONTES_SENTIMENTO], dias: 7 });
    expect(parseFiltroMunicipios({})).toEqual({ redes: [...FONTES_SENTIMENTO], dias: 30 });
  });

  it('lê município, raio em km e dias', () => {
    const f = parseFiltroPosts({ e: '3106200', lat: '-19.92', lon: '-43.94', raio: '5', dias: '3' });
    expect(f).toMatchObject({ municipio: '3106200', centro: { lat: -19.92, lon: -43.94, raioM: 5000 }, dias: 3 });
  });

  it('normaliza termos (minúsculas, sem acento) e escapa regex', () => {
    expect(normalizarTermo('Saúde')).toBe('saude');
    expect(normalizarTermo('C.A.P.S.')).toBe('c\\.a\\.p\\.s\\.');
    expect(parseTermos('Vacinação, UPA')).toEqual(['vacinacao', 'upa']);
  });

  it('rejeita valores inválidos', () => {
    expect(() => parseRedes('twitter')).toThrow(BadRequestException);
    expect(parseRedes('youtube,youtube')).toEqual(['youtube']);
    expect(() => parseFiltroPosts({ dias: '8' })).toThrow(BadRequestException);
    expect(() => parseFiltroPosts({ lat: '-19.9', lon: '-43.9', raio: '7' })).toThrow(BadRequestException);
    expect(() => parseFiltroPosts({ lat: '-19.9' })).toThrow(BadRequestException);
    expect(() => parseFiltroPosts({ e: '310620' })).toThrow(BadRequestException);
  });
});
