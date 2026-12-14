#!/usr/bin/env bash
# Sobe o ambiente de desenvolvimento completo: PostGIS, API (Nest) e web (Angular).
#
#   pnpm dev            # banco + API (:3000) + web (:4200)
#   pnpm dev --rotas    # idem, mais o Valhalla (:8002; ~2 GB de RAM, precisa de `pnpm rotas:preparar`)
#
# Ctrl+C encerra API e web. Os containers continuam de pé: `pnpm db:down` / `pnpm rotas:down`.
set -euo pipefail

RAIZ="$(cd "$(dirname "$0")/.." && pwd)"
cd "$RAIZ"
COMPOSE=(docker compose -f infra/docker-compose.yml)

ROTAS=0
for arg in "$@"; do
  case "$arg" in
    --rotas) ROTAS=1 ;;
    *) echo "Opção desconhecida: $arg (use --rotas)" >&2; exit 1 ;;
  esac
done

if [[ ! -f .env ]]; then
  echo "▸ .env não encontrado: copiando de .env.example"
  cp .env.example .env
fi

[[ -d node_modules ]] || { echo "▸ instalando dependências"; pnpm install; }

echo "▸ subindo PostGIS (aguardando ficar saudável)"
"${COMPOSE[@]}" up -d --wait db

if (( ROTAS )); then
  if [[ -d data/processed/valhalla ]]; then
    echo "▸ subindo Valhalla"
    "${COMPOSE[@]}" --profile rotas up -d valhalla
  else
    echo "▸ sem data/processed/valhalla: rode 'pnpm rotas:preparar' antes. Seguindo sem rotas." >&2
  fi
fi

# Ao sair (Ctrl+C ou um dos processos morrer), derruba tudo que este script iniciou.
trap 'trap - EXIT INT TERM; kill 0 2>/dev/null' EXIT INT TERM

prefixar() { sed -u "s/^/[$1] /"; }

echo "▸ iniciando API em http://localhost:3000 e web em http://localhost:4200"
pnpm dev:api 2>&1 | prefixar api &
pnpm dev:web 2>&1 | prefixar web &

# Se qualquer um cair, encerra o outro também.
wait -n
echo "▸ um dos processos terminou; encerrando o restante" >&2
