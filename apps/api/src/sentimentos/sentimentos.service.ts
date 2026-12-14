import { Inject, Injectable } from '@nestjs/common';
import {
  FONTES_SENTIMENTO,
  mediaPolaridade,
  type ClasseSentimento,
  type ColetaSentimentoDTO,
  type EmocoesPost,
  type FonteSentimento,
  type PoloEmocao,
  type PostsSentimentoDTO,
  type SentimentoMunicipioDTO,
  type SerieSentimentoDTO,
  type TipoPosicao,
} from '@webgissus/domain';
import type { FiltroPosts } from './sentimentos.params.js';
import { SentimentosRepository } from './sentimentos.repository.js';

export const LIMITE_POSTS = 500;

@Injectable()
export class SentimentosService {
  constructor(@Inject(SentimentosRepository) private readonly repo: SentimentosRepository) {}

  async posts(f: FiltroPosts): Promise<PostsSentimentoDTO> {
    const linhas = await this.repo.posts(f, LIMITE_POSTS);
    return {
      total: linhas[0]?.total ?? 0,
      posts: linhas.map((r) => ({
        rede: r.rede as FonteSentimento,
        url: r.url,
        autor: r.autor,
        texto: r.texto,
        criadoEm: r.criado_em,
        polaridade: Number(r.polaridade),
        classe: r.classe as ClasseSentimento,
        emocoes: r.emocoes as EmocoesPost | null,
        tipoPosicao: r.tipo_posicao as TipoPosicao,
        cdMunicipio: r.cd_municipio,
        nomeMunicipio: r.nome_municipio,
        cnes: r.cnes,
        nomeUnidade: r.nome_unidade,
        termos: r.termos,
        lon: r.lon,
        lat: r.lat,
      })),
    };
  }

  serie(f: FiltroPosts): Promise<SerieSentimentoDTO[]> {
    return this.repo.serie(f);
  }

  async municipios(redes: FonteSentimento[], dias: number): Promise<SentimentoMunicipioDTO[]> {
    return (await this.repo.municipios(redes, dias)).map((r) => ({
      cd: r.cd,
      n: r.n,
      positivo: r.positivo,
      neutro: r.neutro,
      negativo: r.negativo,
      media: mediaPolaridade(r.soma, r.n),
      emocoes: r.emocoes as Record<PoloEmocao, number>,
    }));
  }

  async coletas(): Promise<ColetaSentimentoDTO[]> {
    const porRede = new Map((await this.repo.coletas()).map((c) => [c.rede, c]));
    return FONTES_SENTIMENTO.map((rede) => ({
      rede,
      ultimaEm: porRede.get(rede)?.ultima_em ?? null,
      ativa: porRede.get(rede)?.ativa ?? false,
    }));
  }
}
