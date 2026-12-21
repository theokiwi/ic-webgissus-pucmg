import { Module } from '@nestjs/common';
import { CaminhabilidadeController } from './caminhabilidade.controller.js';
import { CaminhabilidadeRepository } from './caminhabilidade.repository.js';
import { CaminhabilidadeService } from './caminhabilidade.service.js';

@Module({
  controllers: [CaminhabilidadeController],
  providers: [CaminhabilidadeService, CaminhabilidadeRepository],
})
export class CaminhabilidadeModule {}
