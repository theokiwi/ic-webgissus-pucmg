import { COR_SEM_DADO, corDaClasse } from '../../core/escala';
import {
  COR_CONTORNO_VIA,
  COR_PROTEGIDA,
  OPACIDADE_PROTEGIDA,
  OPACIDADE_USO_SOLO,
  rotuloVia,
  USO_SOLO,
  VIAS,
  type ClasseVia,
} from '../../core/camadas-osm';
import { COR_SEM_DENSIDADE, CORES_DENSIDADE_SETOR, QUEBRAS_DENSIDADE_SETOR } from '../../core/setores';
import { TAMANHO_TILE, tracar, type Feicao, type Peca, type Transformacao } from './vetorial';

/** Desenha as peças de um tile no canvas. `z` é o nível pedido pelo Cesium (= zoom Web Mercator de 256 px). */
export type Desenhista = (ctx: CanvasRenderingContext2D, pecas: Peca[], z: number) => void;

function cada(pecas: Peca[], camada: string, fn: (f: Feicao, t: Transformacao) => void): void {
  for (const p of pecas) for (const f of p.feicoes) if (f.camada === camada) fn(f, p.t);
}

/** Espessura de linha que cresce com o zoom (z no padrão de 256 px). */
function espessura(z: number, longe: number, perto: number, z0 = 6, z1 = 14): number {
  const t = Math.min(1, Math.max(0, (z - z0) / (z1 - z0)));
  return longe + (perto - longe) * t;
}

export function coropletico(prop: string, quebras: readonly number[], cores: readonly string[]): Desenhista {
  return (ctx, pecas, z) => {
    cada(pecas, 'municipios', (f, t) => {
      ctx.beginPath();
      tracar(ctx, f, t);
      ctx.fillStyle = f.props[prop] === undefined ? COR_SEM_DADO : corDaClasse(f.props[prop], quebras, cores);
      ctx.fill();
    });
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = espessura(z, 0.3, 1.2, 5, 11);
    ctx.beginPath();
    cada(pecas, 'municipios', (f, t) => tracar(ctx, f, t));
    ctx.stroke();
  };
}

export const COR_MASCARA = 'rgba(15, 23, 42, 0.5)';

/** Escurece tudo o que não é MG: pinta o tile e "recorta" os municípios. */
export const mascara: Desenhista = (ctx, pecas) => {
  ctx.fillStyle = COR_MASCARA;
  ctx.fillRect(0, 0, TAMANHO_TILE, TAMANHO_TILE);
  ctx.globalCompositeOperation = 'destination-out';
  ctx.fillStyle = '#000';
  ctx.beginPath();
  cada(pecas, 'municipios', (f, t) => tracar(ctx, f, t));
  ctx.fill();
  // Cobre as frestas de simplificação entre municípios vizinhos.
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.globalCompositeOperation = 'source-over';
};

export function selecao(cd: string): Desenhista {
  return (ctx, pecas, z) => {
    ctx.beginPath();
    cada(pecas, 'municipios', (f, t) => {
      if (String(f.props['cd'] ?? '') === cd) tracar(ctx, f, t);
    });
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = espessura(z, 3, 6);
    ctx.stroke();
    ctx.strokeStyle = '#0d47a1';
    ctx.lineWidth = espessura(z, 1.6, 3.5);
    ctx.stroke();
  };
}

export const regioes: Desenhista = (ctx, pecas, z) => {
  ctx.save();
  ctx.setLineDash([6, 4]);
  ctx.strokeStyle = 'rgba(55, 71, 79, 0.65)';
  ctx.lineWidth = espessura(z, 0.7, 1.3);
  ctx.beginPath();
  cada(pecas, 'regioes', (f, t) => tracar(ctx, f, t));
  ctx.stroke();
  ctx.restore();
  ctx.strokeStyle = 'rgba(38, 50, 56, 0.9)';
  ctx.lineWidth = espessura(z, 1.4, 2.4);
  ctx.beginPath();
  cada(pecas, 'macros', (f, t) => tracar(ctx, f, t));
  ctx.stroke();
};

export const setores: Desenhista = (ctx, pecas, z) => {
  cada(pecas, 'setores', (f, t) => {
    const d = f.props['densidade'];
    ctx.beginPath();
    tracar(ctx, f, t);
    ctx.fillStyle = typeof d === 'number' ? corDaClasse(d, QUEBRAS_DENSIDADE_SETOR, CORES_DENSIDADE_SETOR) : COR_SEM_DENSIDADE;
    ctx.fill();
  });
  ctx.strokeStyle = 'rgba(93, 64, 55, 0.6)';
  ctx.lineWidth = espessura(z, 0.2, 0.8, 9, 14);
  ctx.beginPath();
  cada(pecas, 'setores', (f, t) => tracar(ctx, f, t));
  ctx.stroke();
};

const COR_USO = new Map(USO_SOLO.map((u) => [u.classe as string, u.cor]));

export const usoSolo: Desenhista = (ctx, pecas) => {
  ctx.globalAlpha = OPACIDADE_USO_SOLO;
  for (const u of USO_SOLO) {
    ctx.beginPath();
    cada(pecas, 'uso_solo', (f, t) => {
      if (f.props['classe'] === u.classe) tracar(ctx, f, t);
    });
    ctx.fillStyle = COR_USO.get(u.classe)!;
    ctx.fill();
  }
  ctx.globalAlpha = 1;
};

export const protegidas: Desenhista = (ctx, pecas, z) => {
  ctx.beginPath();
  cada(pecas, 'areas_protegidas', (f, t) => tracar(ctx, f, t));
  ctx.globalAlpha = OPACIDADE_PROTEGIDA;
  ctx.fillStyle = COR_PROTEGIDA;
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.save();
  ctx.setLineDash([5, 3]);
  ctx.strokeStyle = COR_PROTEGIDA;
  ctx.lineWidth = espessura(z, 1, 2);
  ctx.stroke();
  ctx.restore();
};

const ORDEM_VIAS: ClasseVia[] = ['secundaria', 'principal', 'rodovia'];

export const rodovias: Desenhista = (ctx, pecas, z) => {
  // Fino de longe (o tile de nível baixo aparece ampliado no globo inclinado), largo de perto.
  const fator = espessura(z, 0.15, 1.8, 6, 16);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const classe of ORDEM_VIAS) {
    const v = VIAS[classe];
    ctx.beginPath();
    cada(pecas, 'rodovias', (f, t) => {
      if (f.props['classe'] === classe) tracar(ctx, f, t);
    });
    ctx.strokeStyle = COR_CONTORNO_VIA;
    ctx.lineWidth = v.largura * fator + espessura(z, 0.6, 1.8, 6, 14);
    ctx.stroke();
    ctx.strokeStyle = v.cor;
    ctx.lineWidth = v.largura * fator;
    ctx.stroke();
  }
  if (z >= 12) rotulosVias(ctx, pecas, z);
};

/** Nome da via no maior trecho reto dentro do tile, sempre de pé. */
function rotulosVias(ctx: CanvasRenderingContext2D, pecas: Peca[], z: number): void {
  ctx.font = `600 ${z >= 15 ? 12 : 11}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(255,255,255,0.92)';
  ctx.fillStyle = '#212121';
  const usados: { x: number; y: number }[] = [];
  cada(pecas, 'rodovias', (f, t) => {
    const texto = rotuloVia(f.props);
    if (!texto) return;
    let melhor: { x: number; y: number; ang: number; comp: number } | null = null;
    for (const linha of f.geom) {
      for (let i = 1; i < linha.length; i++) {
        const ax = linha[i - 1].x * t.k + t.ox;
        const ay = linha[i - 1].y * t.k + t.oy;
        const bx = linha[i].x * t.k + t.ox;
        const by = linha[i].y * t.k + t.oy;
        const mx = (ax + bx) / 2;
        const my = (ay + by) / 2;
        if (mx < 0 || my < 0 || mx > TAMANHO_TILE || my > TAMANHO_TILE) continue;
        const comp = Math.hypot(bx - ax, by - ay);
        if (!melhor || comp > melhor.comp) melhor = { x: mx, y: my, ang: Math.atan2(by - ay, bx - ax), comp };
      }
    }
    if (!melhor) return;
    const largura = ctx.measureText(texto).width;
    if (melhor.comp < largura * 0.6) return;
    if (usados.some((u) => Math.hypot(u.x - melhor!.x, u.y - melhor!.y) < 60)) return;
    usados.push(melhor);
    let ang = melhor.ang;
    if (ang > Math.PI / 2) ang -= Math.PI;
    if (ang < -Math.PI / 2) ang += Math.PI;
    ctx.save();
    ctx.translate(melhor.x, melhor.y);
    ctx.rotate(ang);
    ctx.strokeText(texto, 0, 0);
    ctx.fillText(texto, 0, 0);
    ctx.restore();
  });
}
