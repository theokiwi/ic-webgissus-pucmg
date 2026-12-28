# API para a Fly (ADR 0013): a mesma imagem de apps/api/Dockerfile, com os PMTiles dentro.
# Contexto: raiz do repositório; o ignore é infra/fly/api.Dockerfile.dockerignore (deixa entrar data/processed/tiles).
# Os tiles mudam a cada carga do ETL; cada publicação deles é um novo deploy da API.
FROM node:22-bookworm-slim AS build
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
WORKDIR /repo
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY apps/api/package.json apps/api/
COPY packages/domain/package.json packages/domain/
RUN pnpm install --frozen-lockfile --filter api...
COPY packages/domain packages/domain
COPY apps/api apps/api
RUN pnpm --filter api build \
 && (cd apps/api && node scripts/embutir-dominio.mjs) \
 && pnpm --filter api deploy --legacy --prod /out

FROM node:22-bookworm-slim
ENV NODE_ENV=production PORT=3000 TILES_DIR=/data/tiles
WORKDIR /app
COPY --from=build --chown=node:node /out/ ./
COPY data/processed/tiles/ /data/tiles/
USER node
EXPOSE 3000
CMD ["node", "dist/main.js"]
