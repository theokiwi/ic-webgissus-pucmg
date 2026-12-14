/** Ícones dos pontos do 3D desenhados em canvas (mesmas cores do 2D), com cache. */

const cache = new Map<string, HTMLCanvasElement>();
const DPR = () => Math.min(2, globalThis.devicePixelRatio || 1);

function desenhar(chave: string, lado: number, fn: (ctx: CanvasRenderingContext2D, l: number) => void): HTMLCanvasElement {
  const achado = cache.get(chave);
  if (achado) return achado;
  const r = DPR();
  const c = document.createElement('canvas');
  c.width = c.height = Math.ceil(lado * r);
  const ctx = c.getContext('2d')!;
  ctx.scale(r, r);
  fn(ctx, lado);
  cache.set(chave, c);
  return c;
}

function circulo(ctx: CanvasRenderingContext2D, cx: number, cy: number, raio: number, cor: string, borda: string, larguraBorda: number) {
  ctx.beginPath();
  ctx.arc(cx, cy, raio, 0, Math.PI * 2);
  ctx.fillStyle = cor;
  ctx.fill();
  if (larguraBorda > 0) {
    ctx.lineWidth = larguraBorda;
    ctx.strokeStyle = borda;
    ctx.stroke();
  }
}

/** Tamanho em px de tela do ícone (o canvas tem densidade de pixel maior). */
export function tamanho(c: HTMLCanvasElement): number {
  return c.width / DPR();
}

export function ponto(cor: string): HTMLCanvasElement {
  return desenhar(`p${cor}`, 20, (ctx) => circulo(ctx, 10, 10, 7, cor, '#ffffff', 2));
}

export function anelSelecao(): HTMLCanvasElement {
  return desenhar('sel', 36, (ctx) => {
    ctx.beginPath();
    ctx.arc(18, 18, 14, 0, Math.PI * 2);
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = '#0d47a1';
    ctx.stroke();
  });
}

export function cluster(n: number): HTMLCanvasElement {
  const raio = n >= 500 ? 30 : n >= 100 ? 24 : n >= 25 ? 19 : 15;
  const texto = n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1).replace('.', ',')} mil` : String(n);
  const lado = raio * 2 + 6;
  return desenhar(`c${raio}${texto}`, lado, (ctx) => {
    circulo(ctx, lado / 2, lado / 2, raio, '#37474f', '#ffffff', 2.5);
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 ${raio >= 24 ? 13 : 12}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(texto, lado / 2, lado / 2 + 0.5);
  });
}

export function numerado(cor: string, n: number): HTMLCanvasElement {
  return desenhar(`n${cor}${n}`, 26, (ctx) => {
    circulo(ctx, 13, 13, 10.5, cor, '#ffffff', 2.5);
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(0,0,0,0.45)';
    ctx.strokeText(String(n), 13, 13.5);
    ctx.fillText(String(n), 13, 13.5);
  });
}

export function usuario(): HTMLCanvasElement {
  return desenhar('usuario', 48, (ctx) => {
    circulo(ctx, 24, 24, 22, 'rgba(21,101,192,0.18)', '', 0);
    circulo(ctx, 24, 24, 8, '#1565c0', '#ffffff', 3);
  });
}

export function toque(): HTMLCanvasElement {
  return desenhar('toque', 28, (ctx) => circulo(ctx, 14, 14, 9, '#ffffff', '#d81b60', 4));
}

/** Marcador do Street View: círculo laranja com seta apontando para cima (girado pela direção). */
export function rua(): HTMLCanvasElement {
  return desenhar('rua', 40, (ctx) => {
    ctx.beginPath();
    ctx.moveTo(20, 2);
    ctx.lineTo(28, 14);
    ctx.lineTo(12, 14);
    ctx.closePath();
    ctx.fillStyle = '#ff6f00';
    ctx.fill();
    circulo(ctx, 20, 22, 9, '#ff6f00', '#ffffff', 3);
  });
}
