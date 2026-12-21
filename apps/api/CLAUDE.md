# apps/api — NestJS 12

- NestJS 12 é mais novo que o conhecimento de treino comum. Documentação indexada: https://docs.nestjs.com/llms.txt (uma página markdown por capítulo). Confira lá antes de assumir APIs.
- ESM puro: imports relativos terminam em `.js`; não existe `__dirname` (use `import.meta.dirname`).
- Testes em Vitest (`vi.fn()`, não `jest.fn()`). Unitários: `pnpm test`; e2e: `pnpm test:e2e`.
- Validação: `StandardSchemaValidationPipe` com Zod/Valibot funciona sem decorators; `class-validator` também.
- OpenAPI via `@nestjs/swagger` (será a fonte do cliente tipado do front).
- Lint: oxlint (`pnpm lint`).

## API REST (Fase 2)

Contrato: `packages/domain/src/api.ts` (importe só **tipos**: `import type {...} from '@webgissus/domain'`; categorias em runtime via `@webgissus/domain/categorias.json`). Swagger em `/api/docs`; tiles estáticos (HTTP Range) em `/tiles`; health em `/api/health`.

- Estrutura: um módulo por assunto (`meta`, `regioes`, `municipios`, `estabelecimentos`, `rota`, `caminhabilidade`, `lugares`, `acessos`, `database`), SQL explícito e parametrizado em `*.repository.ts`; validação em `common/params.ts` (funções puras testadas) + `common/pipes.ts`. Sem ORM.
- Injeção sempre com `@Inject(Classe)` explícito: o Vitest não emite `emitDecoratorMetadata`.
- Configuração HTTP (prefixo `api`, CORS, tiles, Swagger) em `src/setup.ts`, usada por `main.ts` e pelos e2e.
- `/acessos` (ADR 0009): `POST` soma +1 em `acesso_diario` (dia, origem, meio, campanha), sem IP nem identificador; `GET ?dias=30` lista os totais. A tabela não é do ETL e `banco:publicar` não a copia.
- "Perto de mim" (`/estabelecimentos/proximos`) só considera `coord_ok = true` (ADR 0003).
- `/caminhabilidade` (ADR 0014): ruas alcançáveis a pé (`/expansion` do Valhalla) com declividade (`/height`), atributos do OSM (`via_pedestre`, `ponto_pedestre`) e o Entorno do Censo (`setor`, `setor_entorno`, de `infra/db/004_caminhabilidade.sql`, carregados por `pipelines/run.sh etl/caminhabilidade.py`). As regras (classes, agregação do Censo) vêm de `@webgissus/domain` em runtime.
- Respostas com gzip (`compression` em `setup.ts`), menos `/tiles`.
- `pnpm start`/`start:dev` carregam `scripts/dominio-ts.mjs` (via `NODE_OPTIONS`) para o Node achar o `.ts` dos imports `./x.js` do domínio; as imagens de produção embutem o domínio e não precisam dele.

Comandos (a partir de `apps/api`, ou `pnpm --filter api <cmd>`):

```
pnpm test            # unitários (src/**/*.spec.ts)
pnpm test:e2e        # e2e contra PostGIS real (precisa de `pnpm db:up` na raiz)
pnpm typecheck | lint | build
pnpm start:dev       # http://localhost:3000/api
```

Os e2e recriam o banco **separado** `webgissus_test` (esquemas `infra/db/001_schema.sql` a `004_caminhabilidade.sql` + os seeds de `test/fixtures/`; o Valhalla é um servidor falso dentro do próprio teste); nunca tocam `webgissus`, que é do ETL. Override: `TEST_ADMIN_URL`, `TEST_DATABASE_URL`.

Variáveis de ambiente (lidas de `.env` em `apps/api` ou na raiz):

| Variável | Padrão | Uso |
|---|---|---|
| `DATABASE_URL` | `postgres://webgissus:webgissus_dev@127.0.0.1:5432/webgissus` | PostGIS |
| `PORT` | `3000` | porta HTTP |
| `CORS_ORIGIN` | `http://localhost:4200` | origens liberadas (lista separada por vírgula) |
| `TILES_DIR` | `<repo>/data/processed/tiles` | diretório servido em `/tiles` |
| `VALHALLA_URL` | (vazio) | base do Valhalla; sem ela `/api/rota` e `/api/caminhabilidade` → 503 e `/api/meta` traz `rotas: false` |
| `PG_POOL_MAX` | `10` | conexões por instância (3 na Vercel) |
| `CESIUM_ION_TOKEN`, `MAPILLARY_TOKEN`, `GOOGLE_MAPS_API_KEY` | (vazio) | tokens de navegador do 3D e do Street View, repassados em `/api/meta` (`mapas`); ADR 0011 |
| `GEOCODER_URL` | `https://photon.komoot.io` | Photon (geocodificador OSM) usado por `/api/lugares` (ADR 0008) |

Na Vercel (ADR 0007) a entrada é `src/vercel.ts`, empacotada por `infra/vercel/build.mjs`; sem tiles nem Swagger.

Na Fly.io (ADR 0013) roda a imagem `infra/fly/api.Dockerfile` (`dist/main.js`, com os PMTiles em `/data/tiles`). As imagens Docker passam por `scripts/embutir-dominio.mjs`, que embute `@webgissus/domain` (TypeScript-fonte) no `dist/main.js`.
