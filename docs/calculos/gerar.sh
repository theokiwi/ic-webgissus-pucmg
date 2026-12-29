#!/usr/bin/env bash
# Gera docs/calculos/calculos.pdf a partir do HTML ao lado (Chromium sem interface).
set -euo pipefail
cd "$(dirname "$0")"
navegador=$(command -v chromium || command -v google-chrome || command -v chrome) || { echo "chromium não encontrado" >&2; exit 1; }
perfil=$(mktemp -d); trap 'rm -rf "$perfil"' EXIT
"$navegador" --headless --disable-gpu --user-data-dir="$perfil" --no-pdf-header-footer \
  --print-to-pdf="$PWD/calculos.pdf" "file://$PWD/calculos.html" 2>/dev/null
ls -lh calculos.pdf
