// Gera public/og.png, o favicon.ico e os ícones do PWA a partir de SVG, rasterizando com o Chromium (Playwright).
// Uso: CHROMIUM=/caminho/do/chromium node apps/web/scripts/gerar-imagens.mjs
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const aqui = dirname(fileURLToPath(import.meta.url));
const publico = resolve(aqui, '../public');
const require = createRequire(import.meta.url);
const { chromium } = require('@playwright/test');

const MARINHO = '#0d2034';
const MENTA = '#7ff0d3';

/** Coração em forma de alfinete com a cruz, numa grade de 32 (o mesmo desenho de `barra.component.ts`). */
const emblema = (cor, cruz) => `
    <path d="M16 27C10 21 4.5 16.8 4.5 11.6 4.5 7.9 7.3 5.4 10.4 5.4 12.8 5.4 14.9 6.7 16 8.8 17.1 6.7 19.2 5.4 21.6 5.4 24.7 5.4 27.5 7.9 27.5 11.6 27.5 16.8 22 21 16 27Z" fill="${cor}"/>
    <path d="M16 9.8v9.4M11.3 14.5h9.4" stroke="${cruz}" stroke-width="3"/>`;

const icone = (tam, { maskable = false } = {}) => {
  // Maskable: o conteúdo fica nos 80% centrais (zona segura) e o fundo vai até a borda.
  const escala = maskable ? 0.8 : 1;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${tam}" height="${tam}" viewBox="0 0 32 32">
  <rect width="32" height="32" rx="${maskable ? 0 : 7}" fill="${MENTA}"/>
  <g transform="translate(16 16) scale(${escala}) translate(-16 -16)">${emblema(MARINHO, MENTA)}
  </g>
</svg>`;
};

const og = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630" font-family="Inter, 'Noto Sans', 'Segoe UI', Roboto, Arial, sans-serif">
  <rect width="1200" height="630" fill="${MARINHO}"/>
  <text x="80" y="130" fill="${MENTA}" font-size="30" font-weight="600" letter-spacing="4">MAPA E INDICADORES</text>
  <text x="80" y="350" fill="#fff" font-size="140" font-weight="800">Saúde MG</text>
  <rect x="84" y="400" width="170" height="10" rx="5" fill="${MENTA}"/>
  <text x="80" y="490" fill="#fff" font-size="44" font-weight="500">Unidades de saúde gratuitas</text>
  <text x="80" y="548" fill="#fff" font-size="44" font-weight="500">em Minas Gerais</text>
  <g transform="translate(790 125) scale(11.5)">${emblema(MENTA, MARINHO)}</g>
</svg>`;

/** Junta PNGs num .ico (formato aceito por todos os navegadores atuais). */
function ico(imagens) {
  const cabecalho = Buffer.alloc(6 + 16 * imagens.length);
  cabecalho.writeUInt16LE(1, 2);
  cabecalho.writeUInt16LE(imagens.length, 4);
  let posicao = cabecalho.length;
  imagens.forEach(({ tam, png }, i) => {
    const e = 6 + 16 * i;
    cabecalho.writeUInt8(tam, e);
    cabecalho.writeUInt8(tam, e + 1);
    cabecalho.writeUInt16LE(1, e + 4);
    cabecalho.writeUInt16LE(32, e + 6);
    cabecalho.writeUInt32LE(png.length, e + 8);
    cabecalho.writeUInt32LE(posicao, e + 12);
    posicao += png.length;
  });
  return Buffer.concat([cabecalho, ...imagens.map((i) => i.png)]);
}

const saidas = [
  ['og.png', og, 1200, 630],
  ['icons/icon-192.png', icone(192), 192, 192],
  ['icons/icon-512.png', icone(512), 512, 512],
  ['icons/icon-maskable-512.png', icone(512, { maskable: true }), 512, 512],
  ['icons/apple-touch-icon.png', icone(180, { maskable: true }), 180, 180],
];

mkdirSync(resolve(publico, 'icons'), { recursive: true });
writeFileSync(resolve(publico, 'icons/icon.svg'), icone(512));

const navegador = await chromium.launch({
  executablePath: process.env.CHROMIUM ?? '/run/current-system/sw/bin/chromium',
  args: ['--no-sandbox'],
});
async function rasterizar(svg, width, height) {
  const pagina = await navegador.newPage({ viewport: { width, height } });
  await pagina.setContent(`<html><body style="margin:0;background:transparent">${svg.replace('<svg', '<svg style="display:block"')}</body></html>`);
  const png = await pagina.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width, height } });
  await pagina.close();
  return png;
}
for (const [arquivo, svg, w, h] of saidas) writeFileSync(resolve(publico, arquivo), await rasterizar(svg, w, h));
const tamanhosIco = [];
for (const tam of [16, 32, 48]) tamanhosIco.push({ tam, png: await rasterizar(icone(tam), tam, tam) });
writeFileSync(resolve(publico, 'favicon.ico'), ico(tamanhosIco));
await navegador.close();
console.log('imagens geradas em', publico);
