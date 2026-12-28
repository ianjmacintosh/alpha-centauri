#!/usr/bin/env bash
#
# Run the Playwright e2e suite — locally by default, or against an
# already-deployed environment.
#
# Usage:
#   scripts/e2e.sh                          # local Worker (default)
#   scripts/e2e.sh production
#   scripts/e2e.sh staging                  # the long-lived staging host
#   scripts/e2e.sh staging <preview-url>
#   scripts/e2e.sh staging --latest
#
# Additional Playwright CLI args pass straight through.

set -uo pipefail

if [[ "${1:-}" == "staging" || "${1:-}" == "production" ]]; then
  ENVIRONMENT="$1"
  shift

  URL_ARG=""
  if [[ "${1:-}" == "--latest" || "${1:-}" == http* ]]; then
    URL_ARG="$1"
    shift
  fi

  source "$(dirname "${BASH_SOURCE[0]}")/lib/resolve-deployed-url.sh"

  BASE_URL=$(resolve_deployed_url "$ENVIRONMENT" "$URL_ARG") || exit 2
  echo "Testing: $BASE_URL"
  echo

  E2E_BASE_URL="$BASE_URL" exec npx playwright test --reporter=list "$@"
fi

exec "$(dirname "${BASH_SOURCE[0]}")/with-test-lock.sh" \
  npx playwright test --reporter=list "$@"
