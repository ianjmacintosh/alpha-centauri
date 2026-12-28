#!/usr/bin/env bash
#
# Interactive wizard to create the three Cloudflare D1 databases
# (prod, stage, dev) and record their database_ids in wrangler.jsonc.

set -euo pipefail

if [[ -t 1 ]] && command -v tput >/dev/null 2>&1 && [[ "$(tput colors 2>/dev/null || echo 0)" -ge 8 ]]; then
  BOLD=$(tput bold); DIM=$(tput dim); RESET=$(tput sgr0)
  BLUE=$(tput setaf 4); GREEN=$(tput setaf 2); YELLOW=$(tput setaf 3); RED=$(tput setaf 1)
else
  BOLD=""; DIM=""; RESET=""; BLUE=""; GREEN=""; YELLOW=""; RED=""
fi

TOTAL_STAGES=6
_STAGE_INDEX=0
SKIPPED=()
APP_SLUG="$(node -e 'console.log(require("./package.json").name)')"
WRANGLER_CONFIG="wrangler.jsonc"
UUID_RE='[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'

_clear() {
  [[ -t 1 ]] || return 0
  if command -v tput >/dev/null 2>&1; then tput clear; else printf '\033[2J\033[3J\033[H'; fi
}

banner() {
  _clear
  printf '\n%s%s  %s%s\n' "$BOLD" "$BLUE" "$1" "$RESET"
  printf '%s  %s stages%s\n\n' "$DIM" "$TOTAL_STAGES" "$RESET"
  pause "Ready to start?"
}

stage() {
  _clear
  _STAGE_INDEX=$((_STAGE_INDEX + 1))
  printf '\n%s%s▸ Stage %s/%s · %s%s\n' \
    "$BOLD" "$BLUE" "$_STAGE_INDEX" "$TOTAL_STAGES" "$1" "$RESET"
}

say()  { printf '  %s\n' "$1"; }
step() { printf '  %s•%s %s\n' "$BLUE" "$RESET" "$1"; }
note() { printf '  %s%s%s\n' "$DIM" "$1" "$RESET"; }
warn() { printf '  %s⚠ %s%s\n' "$YELLOW" "$1" "$RESET"; }

pause() {
  printf '  %s%s%s ' "$DIM" "${1:-Press Enter to continue}" "$RESET"
  read -r _ || true
}

confirm() {
  local reply=""
  printf '  %s? %s [y/N] ' "$YELLOW" "$1"
  read -r reply || true
  [[ "$reply" =~ ^[Yy] ]]
}

ask() {
  local key="$1" prompt="$2" input
  printf '  %s%s%s ' "$BOLD" "$prompt" "$RESET"
  read -r input || true
  printf -v "$key" '%s' "$input"
}

extract_uuid() {
  local found
  found=$(grep -oiE "$UUID_RE" <<<"$1" | head -n1) || true
  printf '%s' "$found"
}

record_db_id() {
  local env="$1" id="$2"
  if node -e '
    const fs = require("node:fs");
    const [file, dbName, newId] = process.argv.slice(1);
    const content = fs.readFileSync(file, "utf8");
    const escaped = dbName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const pattern = new RegExp(
      `("database_name"\\s*:\\s*"${escaped}"[\\s\\S]*?"database_id"\\s*:\\s*)"[^"]*"`,
    );
    if (!pattern.test(content)) process.exit(1);
    const updated = content.replace(pattern, (_, prefix) => `${prefix}"${newId}"`);
    fs.writeFileSync(file, updated);
  ' "$WRANGLER_CONFIG" "${APP_SLUG}-${env}" "$id"; then
    printf '  %s✓ recorded%s %s-%s → %s in %s\n' \
      "$GREEN" "$RESET" "$APP_SLUG" "$env" "$id" "$WRANGLER_CONFIG"
  else
    warn "could not write the id into $WRANGLER_CONFIG automatically."
    note "Edit the env block for ${APP_SLUG}-${env} by hand: set database_id to ${id}"
  fi
}

provision_db() {
  local env="$1" name="${APP_SLUG}-$1" out="" id=""

  say "Database: ${BOLD}${name}${RESET}"
  if ! confirm "Create or look up ${name} with wrangler now?"; then
    ask MANUAL_ID "Paste the database_id for ${name} (or Enter to skip):"
    if [[ -n "${MANUAL_ID:-}" ]]; then
      record_db_id "$env" "$MANUAL_ID"
    else
      SKIPPED+=("record database_id for ${name}")
    fi
    return 0
  fi

  step "Running: npx wrangler d1 create ${name}"
  out=$(npx wrangler d1 create "$name" 2>&1) || true
  id=$(extract_uuid "$out")

  if [[ -z "$id" ]]; then
    note "Create didn't return an id (the database may already exist)."
    step "Running: npx wrangler d1 info ${name}"
    out=$(npx wrangler d1 info "$name" 2>&1) || true
    id=$(extract_uuid "$out")
  fi

  if [[ -z "$id" ]]; then
    warn "Couldn't determine the database_id automatically. Wrangler said:"
    printf '%s\n' "$out" | sed 's/^/    /'
    ask MANUAL_ID "Paste the database_id for ${name}:"
    id="${MANUAL_ID:-}"
  fi

  if [[ -n "$id" ]]; then
    record_db_id "$env" "$id"
  else
    SKIPPED+=("record database_id for ${name}")
  fi
}

banner "${APP_SLUG}: D1 databases & environment setup"

stage "Prerequisites"
say "This wizard creates the three Cloudflare D1 databases (${APP_SLUG}-prod,"
say "${APP_SLUG}-stage, ${APP_SLUG}-dev) and records their IDs in ${WRANGLER_CONFIG}."
note "Database IDs are NOT secrets — commit the edits to ${WRANGLER_CONFIG}."
pause "Ready?"

stage "Authenticate Wrangler"
if npx wrangler whoami 2>/dev/null | grep -qi "logged in"; then
  note "Already logged in:"
  npx wrangler whoami 2>/dev/null | sed 's/^/    /' || true
  confirm "Use this account?" || { step "Running: npx wrangler logout"; npx wrangler logout || true; npx wrangler login; }
else
  step "Running: npx wrangler login"
  npx wrangler login
fi
pause "Right account?"

stage "Production database (${APP_SLUG}-prod)"
provision_db prod

stage "Staging database (${APP_SLUG}-stage)"
say "Per-PR preview deployments bind to this database, never to production."
provision_db stage

stage "Remote dev database (${APP_SLUG}-dev)"
say "Opt-in remote D1 for database-heavy testing before opening a PR."
provision_db dev

stage "Configure the two Workers Builds projects"
step "Production Worker ('${APP_SLUG}'):"
step "  Build command:   npm run migrate:production && CLOUDFLARE_ENV=production npm run build"
step "  Deploy command:  npx wrangler deploy"
step "  Branch:          main (disable non-production branch builds)"
step "Staging Worker ('${APP_SLUG}-staging'):"
step "  Build command:   npm run migrate:staging && CLOUDFLARE_ENV=staging npm run build"
step "  Version command: npx wrangler versions upload"
step "  Enable non-production branch builds; set production branch to an unused branch"
note "See docs/deployment.md for full details."
pause "Done (or noted to do later)?"

printf '\n%s%s  ✓ Setup complete%s\n' "$BOLD" "$GREEN" "$RESET"
if (( ${#SKIPPED[@]} )); then
  warn "still to do by hand:"
  for s in "${SKIPPED[@]}"; do note "  - $s"; done
fi
note "Next:"
note "  1. Review the edits: git diff ${WRANGLER_CONFIG}"
note "  2. Apply migrations: npm run migrate:staging && npm run migrate:production"
