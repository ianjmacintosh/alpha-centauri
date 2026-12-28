#!/usr/bin/env bash
#
# Boot an isolated local Worker for a Playwright e2e run: its own port (5174,
# never a developer's 5173 dev server), its own wiped Miniflare state directory
# (.wrangler/e2e-state), and freshly applied D1 migrations.

set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."

STATE_DIR=.wrangler/e2e-state
PORT=5174

LOCAL_DB="$(node -e '
  const fs = require("node:fs");
  const raw = fs.readFileSync("wrangler.jsonc", "utf8")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/,(\s*[}\]])/g, "$1");
  console.log(JSON.parse(raw).env.local.d1_databases[0].database_name);
')"

rm -rf "$STATE_DIR"
npx wrangler d1 migrations apply "$LOCAL_DB" --env local --local \
  --persist-to "$STATE_DIR"

CLOUDFLARE_PERSIST_DIR="$STATE_DIR" CLOUDFLARE_ENV=local \
  exec npx vite --port "$PORT" --strictPort
