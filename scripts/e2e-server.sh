#!/usr/bin/env bash
#
# Boot an isolated local Worker for a Playwright e2e run: its own port (5174,
# never a developer's 5173 dev server), its own wiped Miniflare state directory
# (.wrangler/e2e-state), and freshly applied D1 migrations.

set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."

STATE_DIR=.wrangler/e2e-state
PORT=5174

rm -rf "$STATE_DIR"
npx wrangler d1 migrations apply text-alpha-centauri-local --env local --local \
  --persist-to "$STATE_DIR"

CLOUDFLARE_PERSIST_DIR="$STATE_DIR" CLOUDFLARE_ENV=local \
  exec npx vite --port "$PORT" --strictPort
