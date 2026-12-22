#!/bin/sh
# Mac et Linux : installe le jeu la première fois, puis le lance.
cd "$(dirname "$0")" || exit 1
if ! node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||a===22&&b>=18?0:1)" 2>/dev/null; then
  echo "Il faut d'abord installer Node.js 24, version « LTS » : https://nodejs.org/fr/download"
  exit 1
fi
if [ ! -e node_modules/.package-lock.json ]; then
  echo "Installation, une seule fois (quelques minutes)…"
  npm ci --no-audit --no-fund || exit 1
fi
exec node tools/essai.ts "$@"
