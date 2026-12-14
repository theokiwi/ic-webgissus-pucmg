#!/usr/bin/env bash
# Executa um script Python dos pipelines dentro do container.
# Ex.: pipelines/run.sh spike/explorar_cnes.py
set -euo pipefail
cd "$(dirname "$0")/.."
IMAGE=webgissus-pipelines
# --network host: no NixOS o DNS do host (127.0.0.53) não chega à rede bridge do Docker
docker build -q --network host -t "$IMAGE" pipelines >/dev/null
docker run --rm --network host \
  --user "$(id -u):$(id -g)" \
  --memory 3g \
  ${DATABASE_URL:+-e DATABASE_URL} \
  ${YOUTUBE_API_KEY:+-e YOUTUBE_API_KEY} ${BLUESKY_HANDLE:+-e BLUESKY_HANDLE} \
  ${BLUESKY_APP_PASSWORD:+-e BLUESKY_APP_PASSWORD} ${MASTODON_INSTANCIA:+-e MASTODON_INSTANCIA} \
  ${MASTODON_TOKEN:+-e MASTODON_TOKEN} ${REDDIT_CLIENT_ID:+-e REDDIT_CLIENT_ID} ${REDDIT_CLIENT_SECRET:+-e REDDIT_CLIENT_SECRET} \
  -v "$PWD/data:/repo/data" \
  -v "$PWD/docs:/repo/docs" \
  -v "$PWD/pipelines:/repo/pipelines:ro" \
  -v "$PWD/packages:/repo/packages:ro" \
  -v "$PWD/infra:/repo/infra:ro" \
  "$IMAGE" python -I "pipelines/$1" "${@:2}"
