#!/usr/bin/env bash
#
# One-shot health check for a Workers Builds environment (staging|production).
#
# Usage:
#   scripts/verify-deployment.sh production
#   scripts/verify-deployment.sh staging <preview-url>
#   scripts/verify-deployment.sh staging --latest
#
# Needs CLOUDFLARE_API_TOKEN set (scoped for Workers Scripts read + D1 read).

set -uo pipefail

usage() {
  cat >&2 <<'USAGE'
Usage:
  scripts/verify-deployment.sh production
  scripts/verify-deployment.sh staging <preview-url>
  scripts/verify-deployment.sh staging --latest
USAGE
}

ENVIRONMENT="${1:-}"
URL_ARG="${2:-}"
TEST_EMAIL="delivered+verify-deployment@resend.dev"

if [[ "$ENVIRONMENT" != "staging" && "$ENVIRONMENT" != "production" ]]; then
  usage
  exit 2
fi

if [[ "$ENVIRONMENT" == "staging" && -z "$URL_ARG" ]]; then
  echo "staging needs either an explicit preview URL or --latest — there is no default." >&2
  usage
  exit 2
fi

if [[ -z "${CLOUDFLARE_API_TOKEN:-}" ]]; then
  echo "CLOUDFLARE_API_TOKEN must be set (wrangler and the Cloudflare API calls both need it)." >&2
  exit 2
fi

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

read_wrangler_env() {
  node -e '
    const fs = require("node:fs");
    const raw = fs.readFileSync(process.argv[1], "utf8")
      .replace(/^\s*\/\/.*$/gm, "")
      .replace(/,(\s*[}\]])/g, "$1");
    const env = JSON.parse(raw).env[process.argv[2]];
    console.log(env.name);
    console.log(env.d1_databases[0].database_name);
  ' "${REPO_ROOT}/wrangler.jsonc" "$1"
}

mapfile -t WRANGLER_ENV_INFO < <(read_wrangler_env "$ENVIRONMENT")
WORKER="${WRANGLER_ENV_INFO[0]:-}"
DB="${WRANGLER_ENV_INFO[1]:-}"
if [[ -z "$WORKER" || -z "$DB" ]]; then
  echo "Could not read worker/DB names for '$ENVIRONMENT' from wrangler.jsonc." >&2
  exit 2
fi

if [[ "$ENVIRONMENT" == "staging" ]]; then
  EXPECT_WORKERS_DEV="true"
  EXPECT_PREVIEWS="true"
else
  EXPECT_WORKERS_DEV="false"
  EXPECT_PREVIEWS="false"
fi

PASS=0
FAIL=0
RESULTS=()

record() {
  local status="$1" label="$2" detail="$3"
  if [[ "$status" == pass ]]; then
    PASS=$((PASS + 1))
    RESULTS+=("✅ ${label} — ${detail}")
  else
    FAIL=$((FAIL + 1))
    RESULTS+=("❌ ${label} — ${detail}")
  fi
}

echo "Verifying ${ENVIRONMENT} (${WORKER})..."
echo

ACCOUNT_ID="${CLOUDFLARE_ACCOUNT_ID:-}"
if [[ -z "$ACCOUNT_ID" ]]; then
  mapfile -t FOUND_ACCOUNTS < <(npx wrangler whoami 2>&1 | grep -oE '[0-9a-f]{32}' | sort -u || true)
  if (( ${#FOUND_ACCOUNTS[@]} == 1 )); then
    ACCOUNT_ID="${FOUND_ACCOUNTS[0]}"
  elif (( ${#FOUND_ACCOUNTS[@]} > 1 )); then
    echo "Multiple Cloudflare accounts found (${FOUND_ACCOUNTS[*]}). Set CLOUDFLARE_ACCOUNT_ID to choose one." >&2
    exit 2
  else
    echo "Could not determine account id from 'wrangler whoami' — check CLOUDFLARE_API_TOKEN." >&2
    exit 2
  fi
fi

LATEST_VERSION_JSON=$(npx wrangler versions list --name "$WORKER" --json 2>/dev/null || true)
LATEST_VERSION_ID=$(jq -r 'sort_by(.number) | last | .id // empty' <<<"$LATEST_VERSION_JSON")

source "$(dirname "${BASH_SOURCE[0]}")/lib/resolve-deployed-url.sh"

BASE_URL=$(resolve_deployed_url "$ENVIRONMENT" "$URL_ARG" "$LATEST_VERSION_ID") || exit 2
echo "Testing: $BASE_URL"
echo

# ── 1. Version bindings ─────────────────────────────────────────────────────
if [[ -z "$LATEST_VERSION_ID" ]]; then
  record fail "Version bindings" "no versions found for $WORKER"
else
  BINDINGS_JSON=$(npx wrangler versions view "$LATEST_VERSION_ID" --name "$WORKER" --json 2>/dev/null || true)
  EXPECTED_DB_ID=$(npx wrangler d1 info "$DB" --json 2>/dev/null | jq -r '.uuid // empty')
  ACTUAL_DB_ID=$(jq -r '.resources.bindings[]? | select(.type=="d1") | .database_id // empty' <<<"$BINDINGS_JSON")
  HAS_SECRET=$(jq -r 'any(.resources.bindings[]?; .name=="BETTER_AUTH_SECRET" and .type=="secret_text")' <<<"$BINDINGS_JSON")
  HAS_TURNSTILE_SECRET=$(jq -r 'any(.resources.bindings[]?; .name=="TURNSTILE_SECRET_KEY" and (.type=="secret_text" or .type=="plain_text"))' <<<"$BINDINGS_JSON")
  HAS_RESEND_KEY=$(jq -r 'any(.resources.bindings[]?; .name=="RESEND_API_KEY" and .type=="secret_text")' <<<"$BINDINGS_JSON")
  TEST_LOGIN_VALUE=$(jq -r '.resources.bindings[]? | select(.name=="TEST_LOGIN_ENABLED") | .text // empty' <<<"$BINDINGS_JSON")

  if [[ -z "$ACTUAL_DB_ID" ]]; then
    record fail "Version bindings" "no D1 binding on latest version ($LATEST_VERSION_ID) — check CLOUDFLARE_ENV in Build command"
  elif [[ -n "$EXPECTED_DB_ID" && "$ACTUAL_DB_ID" != "$EXPECTED_DB_ID" ]]; then
    record fail "Version bindings" "D1 binding points at $ACTUAL_DB_ID, expected $DB ($EXPECTED_DB_ID)"
  elif [[ "$HAS_SECRET" != "true" ]]; then
    record fail "Version bindings" "BETTER_AUTH_SECRET missing from latest version's bindings"
  elif [[ "$HAS_TURNSTILE_SECRET" != "true" ]]; then
    record fail "Version bindings" "TURNSTILE_SECRET_KEY missing from latest version's bindings"
  elif [[ "$ENVIRONMENT" == "production" && "$HAS_RESEND_KEY" != "true" ]]; then
    record fail "Version bindings" "RESEND_API_KEY missing from production bindings — outbound auth email fails closed with 503 without it"
  elif [[ "$ENVIRONMENT" == "production" && "$TEST_LOGIN_VALUE" == "true" ]]; then
    record fail "Version bindings" "TEST_LOGIN_ENABLED is \"true\" on production — must never be set on production"
  elif [[ "$ENVIRONMENT" == "staging" && "$TEST_LOGIN_VALUE" != "true" ]]; then
    record fail "Version bindings" "TEST_LOGIN_ENABLED is not \"true\" on staging (got: ${TEST_LOGIN_VALUE:-<absent>})"
  else
    record pass "Version bindings" "DB ($DB), BETTER_AUTH_SECRET, TURNSTILE_SECRET_KEY, and env flags look right on version $LATEST_VERSION_ID"
  fi
fi

# ── 2. Subdomain / preview trigger ──────────────────────────────────────────
SUBDOMAIN_JSON=$(curl -sf -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" \
  "https://api.cloudflare.com/client/v4/accounts/${ACCOUNT_ID}/workers/scripts/${WORKER}/subdomain" 2>/dev/null || true)
ENABLED=$(jq -r '.result.enabled // empty' <<<"$SUBDOMAIN_JSON")
PREVIEWS=$(jq -r '.result.previews_enabled // empty' <<<"$SUBDOMAIN_JSON")

if [[ -z "$ENABLED" ]]; then
  record fail "Subdomain/preview trigger" "could not read subdomain status from the Cloudflare API"
elif [[ "$ENABLED" != "$EXPECT_WORKERS_DEV" || "$PREVIEWS" != "$EXPECT_PREVIEWS" ]]; then
  record fail "Subdomain/preview trigger" "enabled=$ENABLED previews_enabled=$PREVIEWS (expected enabled=$EXPECT_WORKERS_DEV previews_enabled=$EXPECT_PREVIEWS)"
else
  record pass "Subdomain/preview trigger" "enabled=$ENABLED previews_enabled=$PREVIEWS"
fi

# ── 3. Migrations ───────────────────────────────────────────────────────────
MIGRATIONS_OUT=$(npx wrangler d1 migrations list "$DB" --env "$ENVIRONMENT" --remote 2>&1 || true)
if grep -q "No migrations to apply" <<<"$MIGRATIONS_OUT"; then
  record pass "Migrations" "$DB is fully migrated"
else
  PENDING=$(grep -oE '[0-9]{4}_[A-Za-z0-9_]+\.sql' <<<"$MIGRATIONS_OUT" | paste -sd, - 2>/dev/null)
  record fail "Migrations" "pending on $DB: ${PENDING:-run npm run migrate:$ENVIRONMENT for details}"
fi

# ── 4. Secrets ───────────────────────────────────────────────────────────────
SECRETS_JSON=$(npx wrangler secret list --name "$WORKER" 2>/dev/null || echo '[]')
MISSING_SECRETS=()
if [[ "$(jq -r 'any(.[]?; .name=="BETTER_AUTH_SECRET")' <<<"$SECRETS_JSON")" != "true" ]]; then
  MISSING_SECRETS+=("BETTER_AUTH_SECRET")
fi
if [[ "$ENVIRONMENT" == "production" ]]; then
  if [[ "$(jq -r 'any(.[]?; .name=="TURNSTILE_SECRET_KEY")' <<<"$SECRETS_JSON")" != "true" ]]; then
    MISSING_SECRETS+=("TURNSTILE_SECRET_KEY")
  fi
  if [[ "$(jq -r 'any(.[]?; .name=="RESEND_API_KEY")' <<<"$SECRETS_JSON")" != "true" ]]; then
    MISSING_SECRETS+=("RESEND_API_KEY")
  fi
fi

if (( ${#MISSING_SECRETS[@]} == 0 )); then
  record pass "Secrets" "all required secrets are set on $WORKER"
else
  record fail "Secrets" "missing on $WORKER: ${MISSING_SECRETS[*]}"
fi

# ── 5. Live smoke test ──────────────────────────────────────────────────────
DUMMY_TOKEN="XXXX.DUMMY.TOKEN.XXXX"
ROOT_HTML=$(curl -sS -w '\n%{http_code}' "$BASE_URL/" 2>/dev/null || printf '\n000')
ROOT_STATUS=$(tail -n1 <<<"$ROOT_HTML")
OTP_STATUS=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE_URL/api/auth/email-otp/send-verification-otp" \
  -H "Content-Type: application/json" \
  -H "Origin: ${BASE_URL}" \
  -H "x-turnstile-token: ${DUMMY_TOKEN}" \
  -d "{\"email\":\"${TEST_EMAIL}\",\"type\":\"sign-in\"}" || echo 000)

if [[ "$ENVIRONMENT" == "staging" ]]; then
  OTP_OK=200
  OTP_403_MSG="secret is set but is not the always-pass test secret (see docs/deployment.md)"
else
  OTP_OK=403
  OTP_403_MSG=""
fi

if [[ "$ROOT_STATUS" != "200" ]]; then
  record fail "Live smoke test" "GET $BASE_URL/ -> $ROOT_STATUS (expected 200)"
elif [[ "$OTP_STATUS" == "$OTP_OK" ]]; then
  record pass "Live smoke test" "$BASE_URL up; send-OTP gate returned $OTP_STATUS for dummy token (expected for $ENVIRONMENT)"
elif [[ "$OTP_STATUS" == "429" ]]; then
  record pass "Live smoke test" "$BASE_URL up; send-OTP path is rate limited (429) — gate + limiter reachable"
elif [[ "$OTP_STATUS" == "503" ]]; then
  record fail "Live smoke test" "send-verification-otp -> 503: TURNSTILE_SECRET_KEY (or RESEND_API_KEY on prod) is not set on $WORKER"
elif [[ "$ENVIRONMENT" == "production" && "$OTP_STATUS" == "200" ]]; then
  record fail "Live smoke test" "send-verification-otp -> 200 for a dummy token: production is running a Turnstile TEST secret"
elif [[ "$OTP_STATUS" == "403" ]]; then
  record fail "Live smoke test" "send-verification-otp -> 403: ${OTP_403_MSG}"
else
  record fail "Live smoke test" "send-verification-otp -> $OTP_STATUS (expected $OTP_OK for $ENVIRONMENT)"
fi

# ── 6. Turnstile site key in rendered HTML ──────────────────────────────────
SITE_KEY=$(sed -n 's/.*<meta name="turnstile-site-key" content="\([^"]*\)".*/\1/p' <<<"$ROOT_HTML" | head -n1)
if [[ -z "$SITE_KEY" ]]; then
  record fail "Turnstile site key" "no <meta name=\"turnstile-site-key\"> tag found in GET $BASE_URL/"
elif [[ "$ENVIRONMENT" == "production" && "$SITE_KEY" =~ ^[123]x0{10,}[A-Za-z0-9]{2}$ ]]; then
  record fail "Turnstile site key" "production is serving Cloudflare's TEST site key (${SITE_KEY}) — replace TURNSTILE_SITE_KEY_BY_ENV.production in vite.config.ts"
else
  record pass "Turnstile site key" "page carries site key ${SITE_KEY}"
fi

# ── Report ───────────────────────────────────────────────────────────────────
echo
for r in "${RESULTS[@]}"; do echo "$r"; done
echo
echo "${PASS} passed, ${FAIL} failed."
[[ "$FAIL" -eq 0 ]]
