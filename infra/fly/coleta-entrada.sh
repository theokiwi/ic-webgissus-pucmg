#!/bin/sh
# Entrada da máquina agendada da coleta (infra/fly/coleta.Dockerfile). Mesmo papel do workflow
# antigo do GitHub Actions: baixa o NRC EmoLex (licença de pesquisa, não vai para a imagem) e coleta.
set -eu
cd /repo
if [ -n "${NRC_EMOLEX_URL:-}" ]; then
  python -I -c 'import os, urllib.request; urllib.request.urlretrieve(os.environ["NRC_EMOLEX_URL"], "data/raw/lexicos/NRC-Emotion-Lexicon.zip")' \
    || echo "aviso: não foi possível baixar o NRC EmoLex; a coleta segue sem emoções" >&2
fi
exec python -I pipelines/etl/sentimentos/coletar.py "$@"
