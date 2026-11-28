#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p .work
[ -f .work/cert.pem ] || openssl req -x509 -newkey rsa:2048 -nodes -keyout .work/key.pem -out .work/cert.pem -days 30 -subj "/CN=senseworks.app" 2>/dev/null
[ -f site/app.js ] || npx --yes esbuild@0.28.2 site/app.jsx --bundle --format=esm --jsx=automatic --minify --outfile=site/app.js --define:process.env.NODE_ENV='"production"' --resolve-extensions=.jsx,.js --log-level=warning --alias:react=../../apps/extension/node_modules/react --alias:react-dom=../../apps/extension/node_modules/react-dom
