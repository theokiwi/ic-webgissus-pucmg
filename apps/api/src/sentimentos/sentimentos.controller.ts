import { Controller, Get, Header, Inject, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Texto } from '../common/params.js';
import { parseFiltroMunicipios, parseFiltroPosts } from './sentimentos.params.js';
import { SentimentosService } from './sentimentos.service.js';

/** A coleta roda uma vez por dia: 10 min no navegador, 1 h na CDN. */
const CACHE = 'public, max-age=600, s-maxage=3600';

/** Mapa de sentimentos (ADR 0012). Filtros: e (município), lat/lon/raio, termos, redes, dias. */
@ApiTags('sentimentos')
@Controller('sentimentos')
export class SentimentosController {
  constructor(@Inject(SentimentosService) private readonly service: SentimentosService) {}

  @Get('posts')
  @Header('Cache-Control', CACHE)
  posts(@Query() q: Record<string, Texto>) {
    return this.service.posts(parseFiltroPosts(q));
  }

  @Get('serie')
  @Header('Cache-Control', CACHE)
  serie(@Query() q: Record<string, Texto>) {
    return this.service.serie(parseFiltroPosts(q));
  }

  @Get('municipios')
  @Header('Cache-Control', CACHE)
  municipios(@Query() q: Record<string, Texto>) {
    const { redes, dias } = parseFiltroMunicipios(q);
    return this.service.municipios(redes, dias);
  }

  @Get('coletas')
  @Header('Cache-Control', CACHE)
  coletas() {
    return this.service.coletas();
  }
}
