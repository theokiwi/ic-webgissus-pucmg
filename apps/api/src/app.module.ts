import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AcessosModule } from './acessos/acessos.module.js';
import { CaminhabilidadeModule } from './caminhabilidade/caminhabilidade.module.js';
import { DatabaseModule } from './database/database.module.js';
import { EstabelecimentosModule } from './estabelecimentos/estabelecimentos.module.js';
import { HealthController } from './health/health.controller.js';
import { LugaresModule } from './lugares/lugares.module.js';
import { MetaModule } from './meta/meta.module.js';
import { MunicipiosModule } from './municipios/municipios.module.js';
import { RegioesModule } from './regioes/regioes.module.js';
import { RotaModule } from './rota/rota.module.js';
import { SentimentosModule } from './sentimentos/sentimentos.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: ['.env', '../../.env'] }),
    DatabaseModule,
    MetaModule,
    RegioesModule,
    MunicipiosModule,
    EstabelecimentosModule,
    RotaModule,
    CaminhabilidadeModule,
    LugaresModule,
    AcessosModule,
    SentimentosModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
