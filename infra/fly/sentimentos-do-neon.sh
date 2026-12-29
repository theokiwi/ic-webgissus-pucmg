#!/usr/bin/env bash
# Une ao banco da Fly os sentimentos que a coleta do GitHub Actions gravou só no Neon (ADR 0012/0013).
#
#   infra/fly/sentimentos-do-neon.sh              # mostra o que seria copiado (não grava)
#   infra/fly/sentimentos-do-neon.sh --gravar     # grava, numa transação
#
# Só acrescenta: post que já existe na Fly fica como está; no agregado do mesmo dia, município, unidade e rede
# vale a linha com mais posts (as duas bases nasceram iguais em 2026-12-21, então a maior contém a menor).
# Rode antes de a Fly voltar a coletar o YouTube: os posts copiados não são somados de novo.
set -euo pipefail

RAIZ="$(cd "$(dirname "$0")/../.." && pwd)"
IMAGEM="postgres:18"
FLY="$(command -v fly || command -v flyctl || echo "$HOME/.fly/bin/fly")"
ler() { grep -E "^$1=" "$2" | head -1 | cut -d= -f2- | sed -E 's/^"(.*)"$/\1/'; }

FIM=ROLLBACK
[[ "${1:-}" == "--gravar" ]] && FIM=COMMIT
ORIGEM="$(ler DATABASE_URL_UNPOOLED "$RAIZ/.env.vercel")"
DESTINO="$(ler FLY_MPG_PROXY_URL "$RAIZ/.env.fly")"
CLUSTER="$(ler FLY_MPG_CLUSTER "$RAIZ/.env.fly")"
[[ -n "$ORIGEM" && -n "$DESTINO" && -n "$CLUSTER" ]] || { echo "Faltam variáveis em .env.vercel ou .env.fly." >&2; exit 1; }
export ORIGEM DESTINO
PORTA="$(sed -E 's#.*@[^:/]+:([0-9]+)/.*#\1#' <<<"$DESTINO")"

TMP="$(mktemp -d)"
"$FLY" mpg proxy "$CLUSTER" --local-port "$PORTA" >/dev/null 2>&1 &
PROXY=$!
trap 'kill $PROXY 2>/dev/null || true; rm -rf "$TMP"' EXIT
for _ in $(seq 60); do
  (exec 3<>"/dev/tcp/127.0.0.1/$PORTA") 2>/dev/null && break
  kill -0 $PROXY 2>/dev/null || { echo "O proxy da Fly não subiu." >&2; exit 1; }
  sleep 1
done

POST="rede, id_externo, url, autor, texto, criado_em, coletado_em, termos, categorias, polaridade, classe, emocoes, tipo_posicao, cd_municipio, cnes, geom, relevante"
CONTAGENS="n, n_positivo, n_neutro, n_negativo, soma_polaridade, alegria, tristeza, calma, raiva, agrado, aversao, entusiasmo, medo"
AGREGADO="dia, cd_municipio, cnes, rede, $CONTAGENS"
ATUALIZA="$(sed -E 's/([a-z_]+)/\1 = excluded.\1/g' <<<"$CONTAGENS")"

neon() { docker run --rm --network host -e ORIGEM -e PGOPTIONS='-c default_transaction_read_only=on' "$IMAGEM" sh -c 'psql "$ORIGEM" -v ON_ERROR_STOP=1 -qc "$1"' _ "$1"; }
neon "COPY (SELECT $POST FROM sentimentos.post) TO STDOUT" > "$TMP/post.tsv"
neon "COPY (SELECT $AGREGADO FROM sentimentos.agregado_dia) TO STDOUT" > "$TMP/agregado.tsv"
echo "Neon: $(wc -l < "$TMP/post.tsv") posts, $(wc -l < "$TMP/agregado.tsv") linhas de agregado"

cat > "$TMP/unir.sql" <<SQL
BEGIN;
CREATE TEMP TABLE p (LIKE sentimentos.post INCLUDING DEFAULTS) ON COMMIT DROP;
CREATE TEMP TABLE a (LIKE sentimentos.agregado_dia INCLUDING DEFAULTS) ON COMMIT DROP;
\copy p ($POST) from '/tmp/uniao/post.tsv'
\copy a ($AGREGADO) from '/tmp/uniao/agregado.tsv'
\echo 'posts acrescentados:'
WITH i AS (INSERT INTO sentimentos.post ($POST) SELECT $POST FROM p ON CONFLICT DO NOTHING RETURNING 1) SELECT count(*) FROM i;
\echo 'linhas de agregado novas ou completadas:'
WITH i AS (INSERT INTO sentimentos.agregado_dia AS x ($AGREGADO) SELECT $AGREGADO FROM a
  ON CONFLICT ON CONSTRAINT agregado_dia_chave DO UPDATE SET $ATUALIZA WHERE excluded.n > x.n RETURNING 1) SELECT count(*) FROM i;
\echo 'na Fly depois (posts; posts somados nos agregados):'
SELECT (SELECT count(*) FROM sentimentos.post), (SELECT sum(n) FROM sentimentos.agregado_dia);
$FIM;
SQL
chmod -R a+rX "$TMP"
docker run --rm --network host -e DESTINO -v "$TMP:/tmp/uniao:ro" "$IMAGEM" sh -c 'psql "$DESTINO" -v ON_ERROR_STOP=1 -qAt -f /tmp/uniao/unir.sql'
[[ $FIM == COMMIT ]] && echo "Gravado." || echo "Simulação: nada foi gravado (use --gravar)."
