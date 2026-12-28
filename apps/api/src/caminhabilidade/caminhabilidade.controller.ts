import { Controller, Get, Inject, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CaminhabilidadePipe } from '../common/pipes.js';
import type { CaminhabilidadeParams } from '../common/params.js';
import { CaminhabilidadeService } from './caminhabilidade.service.js';

/** Ruas alcançáveis a pé e métricas de caminhabilidade a partir de um ponto (ADR 0014). */
@ApiTags('caminhabilidade')
@Controller('caminhabilidade')
export class CaminhabilidadeController {
  constructor(@Inject(CaminhabilidadeService) private readonly service: CaminhabilidadeService) {}

  @Get()
  calcular(@Query(CaminhabilidadePipe) p: CaminhabilidadeParams) {
    return this.service.calcular(p);
  }
}
