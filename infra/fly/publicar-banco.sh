#!/usr/bin/env bash
# Copia o banco para o Postgres gerenciado da Fly (cluster webgissus-mg-db). Ver ADR 0013.
#
#   infra/fly/publicar-banco.sh             # depois de cada carga do ETL: banco local → Fly
#   infra/fly/publicar-banco.sh --do-neon   # migração única: cópia completa do Neon → Fly
#
# O cluster só é acessível pela rede privada da Fly; o script abre um `fly mpg proxy` local enquanto roda.
# Lê FLY_MPG_CLUSTER e FLY_MPG_PROXY_URL de .env.fly (não versionado).
# Publicação do ETL: como no Neon (ADR 0007/0009/0012), acesso_diario e o schema sentimentos são da produção
# e ficam fora do dump. A migração do Neon copia tudo, inclusive eles.
set -euo pipefail

RAIZ="$(cd "$(dirname "$0")/../.." && pwd)"
ARQ_ENV="$RAIZ/.env.fly"
CONTAINER="${CONTAINER_DB:-webgissus-db-1}"
IMAGEM="postgres:18"   # cliente 18: o Neon e o cluster da Fly são Postgres 18
FLY="$(command -v fly || command -v flyctl || echo "$HOME/.fly/bin/fly")"

ler() { grep -E "^$1=" "$2" | head -1 | cut -d= -f2- | sed -E 's/^"(.*)"$/\1/'; }

[[ -f "$ARQ_ENV" ]] || { echo "Falta $ARQ_ENV (FLY_MPG_CLUSTER e FLY_MPG_PROXY_URL)." >&2; exit 1; }
CLUSTER="$(ler FLY_MPG_CLUSTER "$ARQ_ENV")"
DESTINO="$(ler FLY_MPG_PROXY_URL "$ARQ_ENV")"
[[ -n "$CLUSTER" && -n "$DESTINO" ]] || { echo "FLY_MPG_CLUSTER ou FLY_MPG_PROXY_URL vazio em $ARQ_ENV." >&2; exit 1; }
PORTA="$(sed -E 's#.*@[^:/]+:([0-9]+)/.*#\1#' <<<"$DESTINO")"
export DESTINO

DO_NEON=0
[[ "${1:-}" == "--do-neon" ]] && DO_NEON=1

if [[ $DO_NEON -eq 1 ]]; then
  [[ -f "$RAIZ/.env.vercel" ]] || { echo "Falta .env.vercel (DATABASE_URL_UNPOOLED do Neon)." >&2; exit 1; }
  ORIGEM="$(ler DATABASE_URL_UNPOOLED "$RAIZ/.env.vercel")"
  [[ -n "$ORIGEM" ]] || { echo "DATABASE_URL_UNPOOLED vazio em .env.vercel." >&2; exit 1; }
  export ORIGEM
else
  docker inspect -f '{{.State.Running}}' "$CONTAINER" 2>/dev/null | grep -q true \
    || { echo "O PostGIS local ($CONTAINER) não está rodando: pnpm db:up" >&2; exit 1; }
fi

echo "▸ proxy para o cluster $CLUSTER (porta $PORTA)"
"$FLY" mpg proxy "$CLUSTER" --local-port "$PORTA" >/dev/null 2>&1 &
PROXY=$!
trap 'kill $PROXY 2>/dev/null || true' EXIT
for _ in $(seq 60); do
  (exec 3<>"/dev/tcp/127.0.0.1/$PORTA") 2>/dev/null && break
  kill -0 $PROXY 2>/dev/null || { echo "O proxy da Fly não subiu (fly mpg proxy $CLUSTER)." >&2; exit 1; }
  sleep 1
done

psql_fly() { docker run -i --rm --network host -e DESTINO "$IMAGEM" sh -c 'psql "$DESTINO" -v ON_ERROR_STOP=1 -q'; }

# O usuário do cluster não é superusuário: as extensões só são ligadas pela Fly, e o dump não as inclui.
EXTENSOES=(postgis pg_trgm unaccent)
SEM_EXT=()
for e in "${EXTENSOES[@]}"; do SEM_EXT+=(--exclude-extension="$e"); done
echo "▸ extensões (${EXTENSOES[*]})"
INSTALADAS="$(docker run --rm --network host -e DESTINO "$IMAGEM" sh -c 'psql "$DESTINO" -Atc "select extname from pg_extension"')"
for e in "${EXTENSOES[@]}"; do
  grep -qx "$e" <<<"$INSTALADAS" \
    || "$FLY" mpg databases extensions enable "$e" --cluster "$CLUSTER" --database "${DESTINO##*/}"
done

# Sem --exit-on-error: avisos de COMMENT/OWNER em extensões são esperados num banco gerenciado.
if [[ $DO_NEON -eq 1 ]]; then
  echo "▸ dump completo do Neon → restore na Fly (as URLs não são exibidas)"
  docker run --rm --network host -e ORIGEM "$IMAGEM" sh -c 'pg_dump -d "$ORIGEM" -Fc --no-owner --no-privileges "$@"' _ "${SEM_EXT[@]}" \
    | docker run -i --rm --network host -e DESTINO "$IMAGEM" \
        sh -c 'pg_restore --no-owner --no-privileges --no-comments --clean --if-exists -d "$DESTINO"' \
    || echo "(pg_restore terminou com avisos; conferindo o resultado abaixo)"
else
  echo "▸ dump do banco local → restore na Fly (a URL não é exibida)"
  docker exec "$CONTAINER" pg_dump -U webgissus -d webgissus -Fc --no-owner --no-privileges "${SEM_EXT[@]}" \
      --exclude-table=acesso_diario --exclude-schema=sentimentos \
    | docker run -i --rm --network host -e DESTINO "$IMAGEM" \
        sh -c 'pg_restore --no-owner --no-privileges --no-comments --clean --if-exists -d "$DESTINO"' \
    || echo "(pg_restore terminou com avisos; conferindo o resultado abaixo)"
  echo "▸ tabela de acessos (não é sobrescrita)"
  psql_fly < "$RAIZ/infra/db/002_acessos.sql"
fi

echo "▸ conferência na Fly"
docker run --rm --network host -e DESTINO "$IMAGEM" sh -c 'psql "$DESTINO" -Atc "
  select '\''municipios='\'' || count(*) from municipio
  union all select '\''estabelecimentos='\'' || count(*) from estabelecimento
  union all select '\''competencia='\'' || max(competencia) from carga
  union all select '\''acessos='\'' || coalesce(sum(n), 0) from acesso_diario
  union all select '\''postgis='\'' || postgis_lib_version();"'
