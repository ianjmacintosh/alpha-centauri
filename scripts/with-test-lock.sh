#!/usr/bin/env bash
#
# Run a heavy local test command only once no other one holds the lock.
#
# Usage: scripts/with-test-lock.sh <command> [args...]
#
# Serializes concurrent Vitest (workerd) and Playwright (Chromium + Miniflare)
# runs via flock on a file in /tmp so parallel agent sessions do not exhaust
# devcontainer memory. Interactive Vitest watch mode skips the lock.

set -uo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
REPO_HASH="$(printf '%s' "$REPO_ROOT" | sha256sum | cut -c1-12)"
LOCK_FILE="${APP_TEST_LOCK:-/tmp/alpha-centauri-heavy-tests-${REPO_HASH}.lock}"

is_vitest_watch() {
  [[ "${1:-}" == "vitest" && -t 1 && -z "${CI:-}" ]] || return 1
  shift
  local arg
  for arg in "$@"; do
    [[ "$arg" == "run" || "$arg" == "--run" ]] && return 1
  done
  return 0
}

if is_vitest_watch "$@"; then
  exec "$(dirname "$0")/memory-guard.sh" "$@"
fi

exec 9>"$LOCK_FILE"
if ! flock -n 9; then
  echo "Another test run holds $LOCK_FILE — waiting for it to finish…" >&2
  flock 9
fi

# Close fd 9 for child processes so a stray child never holds the lock after exit.
"$(dirname "$0")/memory-guard.sh" "$@" 9>&-
