import { Module } from '@nestjs/common';
import { SentimentosController } from './sentimentos.controller.js';
import { SentimentosRepository } from './sentimentos.repository.js';
import { SentimentosService } from './sentimentos.service.js';

@Module({
  controllers: [SentimentosController],
  providers: [SentimentosService, SentimentosRepository],
})
export class SentimentosModule {}
