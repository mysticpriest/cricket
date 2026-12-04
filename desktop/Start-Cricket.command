#!/bin/bash
set -e
cd -- "$(dirname -- "$0")"
if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
  printf '\nInstall Node.js LTS from https://nodejs.org/en/download, then reopen this launcher.\n'
  exit 1
fi
if [ ! -x node_modules/electron/dist/Electron.app/Contents/MacOS/Electron ]; then
  npm install --no-audit --no-fund
fi
exec npm start
