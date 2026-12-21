#!/usr/bin/env node
/**
 * Embute @webgissus/domain em dist/main.js, para a imagem Docker da API.
 *
 * O pacote do domínio exporta o TypeScript-fonte (src/index.ts), e o Node não remove tipos de
 * arquivos dentro de node_modules (ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING). Na Vercel isso não
 * aparecia porque a função inteira é empacotada (infra/vercel/build.mjs). Aqui só o domínio e o código
 * da API entram no arquivo; as dependências npm continuam externas e são lidas de node_modules
 * (o Swagger, por exemplo, precisa dos arquivos estáticos do swagger-ui-dist).
 *
 * Uso (em apps/api, depois de `nest build`): node scripts/embutir-dominio.mjs
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const raiz = new URL('..', import.meta.url);
const pkg = JSON.parse(readFileSync(new URL('package.json', raiz), 'utf8'));
const externos = Object.keys(pkg.dependencies ?? {}).filter((nome) => nome !== '@webgissus/domain');

execFileSync(
  'npx',
  [
    '--yes',
    'esbuild@0.28.2', // mesma versão do package.json da raiz
    'dist/main.js',
    '--bundle',
    '--platform=node',
    '--format=esm',
    '--target=node22',
    '--outfile=dist/main.js',
    '--allow-overwrite',
    '--log-level=warning',
    ...externos.map((nome) => `--external:${nome}`),
  ],
  { cwd: raiz, stdio: 'inherit' },
);
