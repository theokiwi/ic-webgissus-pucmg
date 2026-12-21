/**
 * Deixa o Node carregar @webgissus/domain direto do TypeScript-fonte ao rodar a API localmente
 * (`pnpm start`, `pnpm start:dev`), via `node --import ./scripts/dominio-ts.mjs`.
 *
 * O Node já remove os tipos do .ts do domínio (o pnpm resolve o pacote para packages/domain/src,
 * fora de node_modules), mas não troca os imports relativos `./x.js` — convenção ESM do projeto —
 * por `./x.ts`. Este hook faz só isso, e só para arquivos do domínio. As imagens de produção não
 * precisam dele: lá o domínio é embutido em dist/main.js (scripts/embutir-dominio.mjs e
 * infra/vercel/build.mjs).
 */
import { registerHooks } from 'node:module';

registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context);
    } catch (erro) {
      const doDominio = context.parentURL?.includes('/packages/domain/src/') ?? false;
      if (erro?.code !== 'ERR_MODULE_NOT_FOUND' || !doDominio || !specifier.startsWith('.') || !specifier.endsWith('.js')) {
        throw erro;
      }
      return nextResolve(`${specifier.slice(0, -3)}.ts`, context);
    }
  },
});
