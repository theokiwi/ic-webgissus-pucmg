import type { BBox } from '@webgissus/domain';
import type { TrechoNoMapa } from '../../core/caminhada';
import type { PontoFeature } from '../../core/geojson';
import type { CamadasOsm, Opcoes3d } from '../../core/preferencias-mapa.service';
import type { Tema } from '../../core/temas';

export interface Folgas {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/** Ações do mapa que o componente trata (iguais no 2D e no 3D). */
export interface AcoesMapa {
  verEstabelecimentos(cd: string): void;
  abrirEstabelecimento(cnes: string): void;
  /** Botão "Perto de mim" do mapa. */
  pertoDeMim(): void;
  /** Toque no mapa enquanto o modo "escolher ponto" está ativo. */
  pontoTocado(lat: number, lon: number): void;
  zoomMudou(zoom: number): void;
  /** Chamado quando o mapa terminou de carregar o estilo e as camadas. */
  pronto(): void;
}

/** Enquadramento equivalente entre 2D e 3D (zoom no padrão do MapLibre, tiles de 512 px). */
export interface Vista {
  lon: number;
  lat: number;
  zoom: number;
  /** Rumo em graus (0 = norte). */
  rumo: number;
  /** Inclinação em graus (0 = de cima). */
  inclinacao: number;
}

export interface PontoRua {
  lat: number;
  lon: number;
  /** Direção do olhar em graus (0 = norte), se conhecida. */
  direcao?: number | null;
}

export interface ItemPerto {
  cnes: string;
  categoria: string;
  lon: number;
  lat: number;
}

/** Avisos e estados que o mapa devolve ao componente. */
export interface EventosMapa {
  aviso(msg: string | null): void;
  giro(ativo: boolean): void;
}

/**
 * O que o MapaComponent pede ao mapa. O MapLibre (2D e 3D leve) e o Cesium (3D completo) implementam a mesma
 * interface, então painéis, busca, pesquisa, "perto de mim", raio e rota funcionam em todos (ADR 0011).
 */
export interface ControladorMapa {
  aplicarTema(tema: Tema, quebras: readonly number[]): void;
  definirMunicipio(cd: string | null): void;
  definirPertoAtivo(ativo: boolean): void;
  definirPesquisaAtiva(ativa: boolean): void;
  definirPontos(features: PontoFeature[]): void;
  definirSelecionado(cnes: string | null): void;
  enquadrar(bbox: BBox, folgas: Folgas, animar?: boolean): void;
  focar(lon: number, lat: number, folgas: Folgas): void;
  definirSetores(ligado: boolean): void;
  aproximarAte(zoom: number, folgas: Folgas): void;
  definirCirculoRaio(centro: { lat: number; lon: number } | null, raioKm: number): void;
  definirPerto(itens: ItemPerto[]): void;
  definirUsuario(p: { lat: number; lon: number } | null): void;
  definirToque(p: { lat: number; lon: number } | null): void;
  definirEscolha(ativa: boolean): void;
  definirRota(coordenadas: [number, number][] | null): void;
  /** Ruas alcançáveis a pé (ADR 0014), cada trecho com a cor já calculada; null limpa. */
  definirCaminhada(trechos: readonly TrechoNoMapa[] | null): void;
  enquadrarPontos(coordenadas: [number, number][], folgas: Folgas, maxZoom?: number): void;
  definirCamadasOsm(camadas: CamadasOsm): void;
  /** Posição (e direção) do Street View aberto, para acompanhar no mapa. */
  definirMarcadorRua(p: PontoRua | null): void;
  vista(): Vista;
  irPara(v: Vista, animar?: boolean): void;
  redimensionar(): void;
  destruir(): void;
  /** Opções do 3D; `null` = mapa plano (só o MapLibre alterna entre os dois). */
  definir3d(o: Opcoes3d | null): void;
  /** Gira a câmera em volta do centro da tela até o usuário mexer. */
  girar(ligar: boolean): void;
}
