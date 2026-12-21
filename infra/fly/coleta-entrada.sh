#!/bin/sh
# Entrada da máquina agendada da coleta (infra/fly/coleta.Dockerfile). Mesmo papel do workflow
# antigo do GitHub Actions: baixa o NRC EmoLex (licença de pesquisa, não vai para a imagem) e coleta.
set -eu
cd /repo
if [ -n "${NRC_EMOLEX_URL:-}" ]; then
  # O servidor do NRC recusa (406) o User-Agent padrão do urllib.
  python -I -c 'import os, shutil, urllib.request as u; r = u.urlopen(u.Request(os.environ["NRC_EMOLEX_URL"], headers={"User-Agent": "Mozilla/5.0 (compatible; webgissus-coleta)"}), timeout=60); shutil.copyfileobj(r, open("data/raw/lexicos/NRC-Emotion-Lexicon.zip", "wb"))' \
    || echo "aviso: não foi possível baixar o NRC EmoLex; a coleta segue sem emoções" >&2
fi
exec python -I pipelines/etl/sentimentos/coletar.py "$@"
