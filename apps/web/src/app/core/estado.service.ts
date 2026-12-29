import { isPlatformBrowser } from '@angular/common';
import { computed, inject, Injectable, linkedSignal, PLATFORM_ID, signal } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import type { BBox, CategoriaSlug, FiltroRede, LugarDTO, MacrorregiaoDTO, ModoRota, MunicipioResumoDTO, ProximoDTO } from '@webgissus/domain';
import { corDoTrecho, type CorRuas, type TrechoNoMapa } from './caminhada';
import { normalizar } from '../shared/formatadores';
import { ApiService } from './api.service';
import { HttpErrorResponse } from '@angular/common/http';
import { carregar, mensagemDeErro } from './carregar';
import { calcularQuebras } from './escala';
import {
  arredondarCoord,
  montarUrl,
  parseRota,
  RAIO_PADRAO,
  RAIOS_KM,
  visaoComPesquisa,
  type EstadoRota,
  type Ponto,
  type RaioKm,
} from './estado-url';
import type { PesquisaFeature, PontoFeature } from './geojson';
import { LocalizacaoService } from './localizacao.service';
import { temaPorId, valorTema, type TemaId } from './temas';

/** Naturezas do CNES que contam como rede privada. */
const NATUREZAS_PRIVADAS = ['empresarial', 'sem_fins_lucrativos', 'pessoa_fisica'] as const;

/** Diz se uma natureza do CNES entra no recorte de rede escolhido. */
export function naturezaNaRede(natureza: string, rede: FiltroRede): boolean {
  if (rede === 'todas') return true;
  if (rede === 'publica') return natureza === 'publica';
  return (NATUREZAS_PRIVADAS as readonly string[]).includes(natureza);
}

/** Caixa envolvente aproximada de Minas Gerais. */
export const BBOX_MG: BBox = [-51.05, -22.93, -39.85, -14.22];

export const LIMITE_LISTA = 100;

/** Mensagem exibida quando a API de rotas responde 503 (Valhalla fora do ar ou sem trajeto). */
export const MSG_ROTA_INDISPONIVEL =
  'O cálculo de rotas está indisponível no momento. Você ainda pode abrir o destino no app de mapas.';

export function mensagemDeErroRota(e: unknown): string {
  if (e instanceof HttpErrorResponse && (e.status === 503 || e.status === 504 || e.status === 0)) return MSG_ROTA_INDISPONIVEL;
  return mensagemDeErro(e);
}

/** Mensagem das ruas a pé: 422 = nenhuma via a pé dentro do raio; 503 = Valhalla fora do ar. */
export function mensagemDeErroCaminhada(e: unknown): string {
  if (e instanceof HttpErrorResponse && e.status === 422) {
    return 'Não há rua ou caminho a pé dentro do raio a partir deste ponto. Escolha um ponto mais perto de uma rua ou aumente o raio.';
  }
  if (e instanceof HttpErrorResponse && (e.status === 503 || e.status === 504 || e.status === 0)) {
    return 'O cálculo das ruas a pé está indisponível no momento. A lista e o raio continuam valendo.';
  }
  return mensagemDeErro(e);
}

const iguais = <T>(a: T, b: T): boolean => JSON.stringify(a) === JSON.stringify(b);

const ARREDONDA = (p: Ponto): Ponto => ({ lat: arredondarCoord(p.lat), lon: arredondarCoord(p.lon) });

export interface Selecao {
  macro: string | null;
  regiao: string | null;
  municipio: string | null;
}

/**
- Estado da aplicação: a URL é a fonte da verdade (`rota`); os dados vêm da API
- e tudo o mais é derivado em `computed`.
 */
@Injectable({ providedIn: 'root' })
export class EstadoService {
  private readonly router = inject(Router);
  private readonly api = inject(ApiService);
  private readonly navegador = isPlatformBrowser(inject(PLATFORM_ID));
  readonly localizacao = inject(LocalizacaoService);
  /** Zoom atual do mapa (alimentado pelo controlador); decide se os setores já aparecem. */
  readonly zoomMapa = signal(0);
  /** URL de onde a ficha foi aberta, quando veio de "Perto de mim" (para o botão voltar). */
  private voltarPara: string | null = null;

  readonly rota = signal<EstadoRota>(parseRota(this.router.url));
  private readonly tentativa = signal(1);

  // --- dados globais (carregados só no navegador) ---
  private readonly chaveGlobal = computed(() => (this.navegador ? this.tentativa() : null));
  readonly meta = carregar(this.chaveGlobal, () => this.api.meta());
  readonly regioes = carregar(this.chaveGlobal, () => this.api.regioes());
  readonly municipios = carregar(this.chaveGlobal, () => this.api.municipios());

  // --- ficha e município atual ---
  readonly cnes = computed(() => (this.navegador && this.rota().visao === 'estabelecimento' ? this.rota().cnes : null));
  readonly ficha = carregar(this.cnes, (c) => this.api.estabelecimento(c));

  /** Município exibido com pontos: o da rota, ou o do estabelecimento aberto (mantém o anterior enquanto a ficha carrega). */
  readonly cdMunicipio = linkedSignal<{ r: EstadoRota; f: string | null }, string | null>({
    source: () => ({ r: this.rota(), f: this.ficha.dado()?.municipio.cd ?? null }),
    computation: ({ r, f }, anterior) => {
      if (!this.navegador) return null;
      if (r.visao === 'municipio') return r.cd;
      if (r.visao === 'estabelecimento') return f ?? anterior?.value ?? null;
      return null;
    },
  });
  readonly municipio = carregar(this.cdMunicipio, (cd) => this.api.municipio(cd));
  readonly pontos = carregar(this.cdMunicipio, (cd) => this.api.estabelecimentosDoMunicipio(cd));

  // --- perto de mim ---
  private readonly chavePerto = computed(
    () => {
      const r = this.rota();
      if (!this.navegador || r.visao !== 'perto' || !r.ponto) return null;
      return { ...r.ponto, cat: r.cat, raio: r.raio, tentativa: this.tentativa() };
    },
    { equal: iguais },
  );
  readonly perto = carregar(this.chavePerto, (k) =>
    this.api.proximos(k.lat, k.lon, { categoria: k.cat, limite: 500, raioKm: k.raio }),
  );

  /** Estabelecimentos dentro do raio com os filtros locais de rede e texto aplicados (usado na lista e no mapa). */
  readonly pertoFiltrado = computed<ProximoDTO[]>(() => {
    const itens = this.perto.dado() ?? [];
    const { rede } = this.rota();
    const q = normalizar(this.rota().q);
    return itens.filter((p) => {
      if (!naturezaNaRede(p.natureza, rede)) return false;
      if (!q) return true;
      return normalizar(`${p.nome} ${p.bairro ?? ''} ${p.municipio}`).includes(q);
    });
  });

  // --- pesquisa por tipo de unidade e critério do município (ADR 0010) ---
  /** O bloco de pesquisa foi aberto: só então a lista de tipos é buscada. */
  readonly pesquisaAberta = signal(false);
  private readonly chaveTipos = computed(() =>
    this.navegador && (this.pesquisaAberta() || this.rota().tipo !== null) ? this.tentativa() : null,
  );
  readonly tiposUnidade = carregar(this.chaveTipos, () => this.api.tiposUnidade());

  private readonly chavePesquisa = computed(
    () => {
      const r = this.rota();
      if (!this.navegador || !visaoComPesquisa(r.visao) || r.tipo === null) return null;
      return {
        tipo: r.tipo,
        criterio: r.tema,
        min: r.min,
        max: r.max,
        macro: r.visao === 'macro' ? r.cd : null,
        regiao: r.visao === 'regiao' ? r.cd : null,
        tentativa: this.tentativa(),
      };
    },
    { equal: iguais },
  );
  readonly pesquisa = carregar(this.chavePesquisa, ({ tentativa: _, ...p }) => this.api.pesquisa(p));
  readonly pesquisaAtiva = computed(() => this.chavePesquisa() !== null);
  readonly resultadoPesquisa = computed<PesquisaFeature[]>(() =>
    this.pesquisaAtiva() ? (this.pesquisa.dado()?.features ?? []) : [],
  );

  // --- rota até o estabelecimento da ficha ---
  /** O servidor desenha rotas (Valhalla)? Sem isso, "Como chegar" oferece só os links externos. */
  readonly rotasDisponiveis = computed(() => this.meta.dado()?.rotas === true);
  private readonly chaveRota = computed(
    () => {
      const r = this.rota();
      const f = this.ficha.dado();
      if (!this.navegador || !this.rotasDisponiveis() || r.visao !== 'estabelecimento' || !r.modoRota || !r.de || !f) return null;
      return { modo: r.modoRota, de: r.de, para: { lat: f.lat, lon: f.lon }, tentativa: this.tentativa() };
    },
    { equal: iguais },
  );
  readonly rotaCalculada = carregar(this.chaveRota, (k) => this.api.rota(k.de, k.para, k.modo), mensagemDeErroRota);

  // --- ruas a pé a partir do ponto de "perto" (ADR 0014) ---
  private readonly chaveCaminhada = computed(
    () => {
      const r = this.rota();
      if (!this.navegador || !this.rotasDisponiveis() || r.visao !== 'perto' || !r.ponto || !r.ape) return null;
      return {
        ...r.ponto,
        raio: r.raio,
        criterios: { velocidadeKmh: r.velocidade, calcada: r.calcada, iluminacao: r.luz, cadeiraDeRodas: r.cadeira },
        tentativa: this.tentativa(),
      };
    },
    { equal: iguais },
  );
  readonly caminhada = carregar(
    this.chaveCaminhada,
    (k) => this.api.caminhabilidade(k.lat, k.lon, k.raio, k.criterios),
    mensagemDeErroCaminhada,
  );

  /** Tempo a pé pela rede (s) das unidades alcançáveis, por CNES; vazio sem a camada a pé. */
  readonly temposAPe = computed(() => new Map((this.caminhada.dado()?.unidades ?? []).map((u) => [u.cnes, u.tempoS])));

  /** Ruas alcançáveis já com a cor do modo escolhido; null sem a camada a pé. */
  readonly trechosNoMapa = computed<TrechoNoMapa[] | null>(() => {
    const d = this.caminhada.dado();
    if (!d) return null;
    const modo = this.rota().corRuas;
    return d.trechos.features.map((f) => ({
      coords: f.geometry.coordinates as [number, number][],
      cor: corDoTrecho(f.properties, modo, d.tempoMaxS),
    }));
  });

  // --- derivados ---
  readonly tema = computed(() => this.rota().tema);
  readonly temaDef = computed(() => temaPorId(this.tema()));
  readonly listaMunicipios = computed<MunicipioResumoDTO[]>(() => this.municipios.dado() ?? []);

  /** Quebras da escala do tema, calculadas sobre todos os municípios de MG. */
  readonly quebras = computed(() => {
    const t = this.tema();
    return calcularQuebras(this.listaMunicipios().map((m) => valorTema(m, t)));
  });

  readonly selecao = computed<Selecao>(() => {
    const r = this.rota();
    const macros = this.regioes.dado() ?? [];
    const vazio: Selecao = { macro: null, regiao: null, municipio: null };
    if (r.visao === 'macro') return { ...vazio, macro: r.cd };
    if (r.visao === 'regiao') {
      const macro = macros.find((m) => m.regioes.some((x) => x.cd === r.cd))?.cd ?? null;
      return { macro, regiao: r.cd, municipio: null };
    }
    const cd = this.cdMunicipio();
    if (cd) {
      const m = this.listaMunicipios().find((x) => x.cd === cd);
      return { macro: m?.cdMacro ?? null, regiao: m?.cdRegiao ?? null, municipio: cd };
    }
    return vazio;
  });

  /** Municípios do recorte atual (macro/região), usados nos seletores e na lista. */
  readonly municipiosDoRecorte = computed(() => {
    const s = this.selecao();
    return this.listaMunicipios().filter((m) =>
      s.regiao ? m.cdRegiao === s.regiao : s.macro ? m.cdMacro === s.macro : true,
    );
  });

  /** Lista ordenada pelo tema (maior primeiro, sem dado por último), limitada a 100. */
  readonly ranking = computed(() => {
    const t = this.tema();
    return this.municipiosDoRecorte()
      .map((m) => ({ m, v: valorTema(m, t) }))
      .sort((a, b) => (b.v ?? -Infinity) - (a.v ?? -Infinity) || a.m.nome.localeCompare(b.m.nome, 'pt-BR'))
      .slice(0, LIMITE_LISTA);
  });

  /** Totais do recorte (MG inteiro quando nada está selecionado). */
  readonly totaisRecorte = computed(() => {
    const lista = this.municipiosDoRecorte();
    const meta = this.meta.dado();
    if (!this.selecao().macro && !this.selecao().regiao && meta) {
      return { ...meta.totais, porCategoria: meta.porCategoria as Partial<Record<CategoriaSlug, number>> };
    }
    const porCategoria: Partial<Record<CategoriaSlug, number>> = {};
    let populacao = 0;
    let estabelecimentos = 0;
    for (const m of lista) {
      populacao += m.populacao ?? 0;
      estabelecimentos += m.totalEstabelecimentos;
      for (const [k, v] of Object.entries(m.porCategoria) as [CategoriaSlug, number][]) {
        porCategoria[k] = (porCategoria[k] ?? 0) + v;
      }
    }
    return { municipios: lista.length, estabelecimentos, populacao, porCategoria };
  });

  readonly macros = computed<MacrorregiaoDTO[]>(() => this.regioes.dado() ?? []);

  /** Pontos do município filtrados só pelo texto (base das contagens por categoria). */
  private readonly pontosPorTexto = computed<PontoFeature[]>(() => {
    const todos = this.pontos.dado()?.features ?? [];
    const q = normalizar(this.rota().q);
    if (!q) return todos;
    return todos.filter((f) => normalizar(`${f.properties.nome} ${f.properties.bairro ?? ''}`).includes(q));
  });

  readonly contagemPorCategoria = computed(() => {
    const c: Partial<Record<CategoriaSlug, number>> = {};
    for (const f of this.pontosPorTexto()) c[f.properties.categoria] = (c[f.properties.categoria] ?? 0) + 1;
    return c;
  });

  /** Pontos visíveis: filtros de texto, categoria e rede aplicados. */
  readonly pontosVisiveis = computed<PontoFeature[]>(() => {
    const { cat, rede } = this.rota();
    const base = this.pontosPorTexto();
    const porCat = cat ? base.filter((f) => f.properties.categoria === cat) : base;
    if (rede === 'todas') return porCat;
    return porCat.filter((f) => naturezaNaRede(f.properties.natureza, rede));
  });

  /** Pontos no mapa: os do município aberto, ou o resultado da pesquisa por tipo no painel de MG. */
  readonly pontosNoMapa = computed<PontoFeature[]>(() =>
    this.cdMunicipio() ? this.pontosVisiveis() : this.resultadoPesquisa(),
  );

  /** Região a enquadrar no mapa; muda de identidade só quando o alvo muda. */
  readonly alvo = computed<{ chave: string; bbox: BBox }>(() => {
    const r = this.rota();
    const macros = this.macros();
    if (r.visao === 'estabelecimento') {
      // A ficha centraliza no ponto; não reenquadra o município.
      return { chave: 'estabelecimento', bbox: BBOX_MG };
    }
    if (r.visao === 'macro') {
      const m = macros.find((x) => x.cd === r.cd);
      if (m) return { chave: `macro:${m.cd}`, bbox: m.bbox };
    } else if (r.visao === 'regiao') {
      for (const m of macros) {
        const reg = m.regioes.find((x) => x.cd === r.cd);
        if (reg) return { chave: `regiao:${reg.cd}`, bbox: reg.bbox };
      }
    } else if (this.cdMunicipio()) {
      const mun = this.municipio.dado();
      if (mun && mun.cd === this.cdMunicipio()) return { chave: `municipio:${mun.cd}`, bbox: mun.bbox };
    } else if (r.visao === 'mg') {
      return { chave: 'mg', bbox: BBOX_MG };
    }
    return { chave: 'pendente', bbox: BBOX_MG };
  });

  readonly carregandoGeral = computed(
    () =>
      this.meta.carregando() ||
      this.regioes.carregando() ||
      this.municipios.carregando() ||
      this.municipio.carregando() ||
      this.pontos.carregando() ||
      this.pesquisa.carregando(),
  );

  readonly erroGeral = computed(
    () => this.meta.erro() ?? this.regioes.erro() ?? this.municipios.erro() ?? this.municipio.erro() ?? this.pontos.erro(),
  );

  constructor() {
    this.router.events.subscribe((e) => {
      if (e instanceof NavigationEnd) this.rota.set(parseRota(e.urlAfterRedirects));
    });
  }

  // --- navegação (a URL muda; `rota` segue) ---
  private ir(parcial: Partial<EstadoRota>, substituir = false): void {
    const url = montarUrl({ ...this.rota(), ...parcial });
    void this.router.navigateByUrl(url, { replaceUrl: substituir });
  }

  tentarNovamente(): void {
    this.tentativa.update((n) => n + 1);
  }

  /** Troca o tema; a faixa da pesquisa é de outro indicador (outra unidade), então é descartada. */
  definirTema(tema: TemaId): void {
    if (tema === this.rota().tema) return;
    this.ir({ tema, min: null, max: null }, true);
  }

  /** Aplica a pesquisa por tipo; o critério é o tema atual. */
  pesquisar(tipo: number, min: number | null, max: number | null): void {
    this.ir({ tipo, min, max }, true);
  }

  limparPesquisa(): void {
    this.ir({ tipo: null, min: null, max: null }, true);
  }

  irParaMg(): void {
    this.ir({ visao: 'mg', cd: null, cnes: null, cat: null, q: '' });
  }

  selecionarMacro(cd: string | null): void {
    if (!cd) return this.irParaMg();
    this.ir({ visao: 'macro', cd, cnes: null, cat: null, q: '' });
  }

  selecionarRegiao(cd: string | null): void {
    if (cd) return this.ir({ visao: 'regiao', cd, cnes: null, cat: null, q: '' });
    this.selecionarMacro(this.selecao().macro);
  }

  selecionarMunicipio(cd: string | null): void {
    if (cd) return this.ir({ visao: 'municipio', cd, cnes: null, cat: null, q: '' });
    const s = this.selecao();
    if (s.regiao) this.selecionarRegiao(s.regiao);
    else this.selecionarMacro(s.macro);
  }

  filtrarCategoria(cat: CategoriaSlug | null): void {
    this.ir({ cat: this.rota().cat === cat ? null : cat }, true);
  }

  filtrarRede(rede: FiltroRede): void {
    this.ir({ rede: this.rota().rede === rede ? 'todas' : rede }, true);
  }

  filtrarTexto(q: string): void {
    this.ir({ q }, true);
  }

  abrirEstabelecimento(cnes: string): void {
    // Vindo de "perto" ou de uma pesquisa por tipo, fechar a ficha volta à lista de onde ela saiu.
    this.voltarPara = this.rota().visao === 'perto' || this.pesquisaAtiva() ? this.router.url : null;
    this.ir({ visao: 'estabelecimento', cnes, cd: null, modoRota: null, de: null });
  }

  /** Fecha a ficha e volta ao município (mantendo filtros), ou a MG se não houver município. */
  fecharFicha(): void {
    if (this.voltarPara) {
      const url = this.voltarPara;
      this.voltarPara = null;
      void this.router.navigateByUrl(url);
      return;
    }
    const cd = this.cdMunicipio();
    if (cd) this.ir({ visao: 'municipio', cd, cnes: null });
    else this.irParaMg();
  }

  /** "Limpar": volta à visão inicial de MG, sem seleção nem filtros (o tema é mantido). */
  limpar(): void {
    this.ir({ visao: 'mg', cd: null, cnes: null, cat: null, q: '', tipo: null, min: null, max: null });
  }

  // --- perto de mim ---

  /**
- Abre a visão "perto" num ponto (arredondado a 4 casas); sem ponto, mostra as opções para obtê-lo.
- `onde` é o nome do lugar buscado; GPS e toque no mapa não têm nome.
   */
  irParaPerto(ponto: Ponto | null, substituir = false, onde = ''): void {
    const raioAtual = this.rota().visao === 'perto' ? this.rota().raio : RAIO_PADRAO;
    this.ir(
      {
        visao: 'perto', cd: null, cnes: null, cat: null, q: '', raio: raioAtual, modoRota: null, de: null,
        ponto: ponto && ARREDONDA(ponto), onde: ponto ? onde : '',
      },
      substituir,
    );
  }

  /** Bairro ou endereço escolhido na busca: estabelecimentos perto dele. */
  irParaLugar(l: LugarDTO): void {
    this.localizacao.cancelarEscolha();
    this.irParaPerto({ lat: l.lat, lon: l.lon }, false, l.descricao ? `${l.nome}, ${l.descricao}` : l.nome);
  }

  /** "Perto de mim": abre o painel e pede a localização ao navegador. */
  async pertoDeMim(): Promise<void> {
    this.localizacao.cancelarEscolha();
    this.irParaPerto(null);
    const p = await this.localizacao.obter();
    if (p) this.irParaPerto(p, true);
  }

  /** Atualiza a posição do painel "perto" via GPS. */
  async atualizarPosicao(): Promise<void> {
    const p = await this.localizacao.obter();
    if (p) this.irParaPerto(p, true);
  }

  definirRaio(raio: RaioKm): void {
    this.ir({ raio }, true);
  }

  ampliarRaio(): void {
    const idx = RAIOS_KM.indexOf(this.rota().raio);
    const proximo = idx >= 0 && idx < RAIOS_KM.length - 1 ? RAIOS_KM[idx + 1] : 100;
    this.ir({ raio: proximo }, true);
  }

  // --- ruas a pé ---

  definirCaminhada(ape: boolean): void {
    this.ir({ ape }, true);
  }

  definirVelocidade(velocidade: number): void {
    this.ir({ velocidade }, true);
  }

  alternarCriterio(c: 'calcada' | 'luz' | 'cadeira'): void {
    this.ir({ [c]: !this.rota()[c] }, true);
  }

  definirCorRuas(corRuas: CorRuas): void {
    this.ir({ corRuas }, true);
  }

  escolherNoMapa(para: 'perto' | 'rota'): void {
    this.localizacao.iniciarEscolha(para);
  }

  /** "Usar este ponto": aplica o ponto tocado no mapa ao que pediu a escolha. */
  confirmarPontoTocado(): void {
    const p = this.localizacao.pontoTocado();
    const para = this.localizacao.escolhendo();
    this.localizacao.cancelarEscolha();
    if (!p || !para) return;
    if (para === 'perto') this.irParaPerto(p, this.rota().visao === 'perto');
    else this.ir({ modoRota: this.rota().modoRota ?? 'auto', de: ARREDONDA(p) }, true);
  }

  // --- rotas ---

  /** Escolhe o modo e calcula a rota; sem origem conhecida, pede a localização. */
  async comoChegar(modo: ModoRota): Promise<void> {
    const r = this.rota();
    let de: Ponto | null = r.de ?? this.localizacao.posicao();
    if (!de) {
      this.ir({ modoRota: modo, de: null }, true);
      de = await this.localizacao.obter();
    }
    this.ir({ modoRota: modo, de: de && ARREDONDA(de) }, true);
  }

  limparRota(): void {
    this.ir({ modoRota: null, de: null }, true);
  }

  // --- setores ---

  /** Pedidos para o mapa aproximar até os setores aparecerem (contador: cada pedido é um valor novo). */
  readonly pedidoZoomSetores = signal(0);

  /** Liga/desliga os setores; ao ligar, o mapa aproxima até o zoom em que eles aparecem. */
  definirSetores(ligado: boolean): void {
    this.ir({ setores: ligado }, true);
    if (ligado) this.aproximarSetores();
  }

  aproximarSetores(): void {
    this.pedidoZoomSetores.update((n) => n + 1);
  }
}