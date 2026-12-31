#!/usr/bin/env bash
# Publica o projeto na Fly.io a partir desta máquina. Ver ADR 0013.
#
#   pnpm deploy:fly                 # tudo: rotas, api, site e coleta
#   pnpm deploy:fly api site        # só as partes pedidas (rotas | api | site | coleta)
#
# Os builds rodam no builder remoto da Fly (--remote-only): nada de Docker pesado aqui.
# Ignore: o BuildKit usa infra/fly/<x>.Dockerfile.dockerignore quando existe; senão, o .dockerignore da raiz.
# Pré-requisitos: `fly auth login` (uma vez), tiles em data/processed/tiles (ETL) e, para as rotas,
# data/processed/valhalla (pnpm rotas:preparar). O banco é publicado à parte: pnpm banco:publicar:fly.
set -euo pipefail

RAIZ="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$RAIZ"
FLY="$(command -v fly || command -v flyctl || echo "$HOME/.fly/bin/fly")"
[[ -x "$FLY" ]] || { echo "flyctl não encontrado (curl -L https://fly.io/install.sh | sh)." >&2; exit 1; }
fly() { "$FLY" "$@"; }

fly auth whoami >/dev/null 2>&1 || { echo "Faça login antes: fly auth login" >&2; exit 1; }

PARTES=("$@")
[[ ${#PARTES[@]} -eq 0 ]] && PARTES=(rotas api site coleta)

# Serviços internos não recebem IP público: a API e o Valhalla só respondem por Flycast (.flycast).
ip_privado() {
  local app="$1"
  fly ips list -a "$app" --json | grep -q '"private_v6"' \
    || fly ips allocate-v6 --private -a "$app" >/dev/null
}

deploy_rotas() {
  local ctx="data/processed/valhalla"
  [[ -f "$ctx/valhalla_tiles.tar" && -d "$ctx/elevation_data" ]] \
    || { echo "Falta $ctx/valhalla_tiles.tar ou elevation_data: pnpm rotas:preparar" >&2; exit 1; }
  ip_privado webgissus-mg-rotas
  echo "▸ rotas (Valhalla, ~1 GB de tiles + ~1 GB de elevação na imagem)"
  fly deploy "$ctx" -c "$RAIZ/infra/fly/rotas.toml" --dockerfile "$RAIZ/infra/fly/rotas.Dockerfile" \
    --remote-only --no-public-ips --ha=false
}

deploy_api() {
  for t in municipios regioes setores; do
    [[ -f "data/processed/tiles/$t.pmtiles" ]] || { echo "Falta data/processed/tiles/$t.pmtiles: rode o ETL." >&2; exit 1; }
  done
  ip_privado webgissus-mg-api
  echo "▸ api (com os PMTiles)"
  fly deploy . -c "$RAIZ/infra/fly/api.toml" --dockerfile "$RAIZ/infra/fly/api.Dockerfile" \
    --remote-only --no-public-ips --ha=false
}

deploy_site() {
  # O endereço público é o nome do app (ADR 0016). A Fly não renomeia apps: o primeiro deploy cria o app.
  local app
  app="$(sed -nE "s/^app = '([^']+)'.*/\1/p" "$RAIZ/infra/fly/site.toml")"
  fly status -a "$app" >/dev/null 2>&1 || fly apps create "$app"
  echo "▸ site (SSR) em $app"
  fly deploy . -c "$RAIZ/infra/fly/site.toml" --dockerfile "$RAIZ/apps/web/Dockerfile" \
    --remote-only --ha=false
}

# A coleta não é um serviço: é uma máquina agendada que roda uma vez por dia e para.
deploy_coleta() {
  local app="webgissus-mg-coleta" rotulo imagem id
  rotulo="coleta-$(date +%Y%m%d%H%M%S)"
  imagem="registry.fly.io/$app:$rotulo"
  echo "▸ coleta (imagem $rotulo)"
  fly deploy . -c "$RAIZ/infra/fly/coleta.toml" --dockerfile "$RAIZ/infra/fly/coleta.Dockerfile" \
    --remote-only --build-only --push --image-label "$rotulo"
  id="$(fly machines list -a "$app" --json | grep -o '"id": *"[^"]*"' | head -1 | sed -E 's/.*"([^"]*)"$/\1/' || true)"
  if [[ -n "$id" ]]; then
    fly machine update "$id" -a "$app" --image "$imagem" --skip-start --yes
  else
    fly machine run "$imagem" -a "$app" --region iad --schedule daily --restart no \
      --vm-size shared-cpu-1x --vm-memory 2048 --name coleta-diaria \
      --env MASTODON_INSTANCIA=https://mastodon.social \
      --env NRC_EMOLEX_URL=https://saifmohammad.com/WebDocs/Lexicons/NRC-Emotion-Lexicon.zip
  fi
}

for p in "${PARTES[@]}"; do
  case "$p" in
    rotas) deploy_rotas ;;
    api) deploy_api ;;
    site) deploy_site ;;
    coleta) deploy_coleta ;;
    *) echo "Parte desconhecida: $p (use rotas | api | site | coleta)" >&2; exit 1 ;;
  esac
done

echo "▸ pronto: https://saudemg.fly.dev"
