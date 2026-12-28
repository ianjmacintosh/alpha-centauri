# Shared by verify-deployment.sh and e2e.sh: resolves what "staging" /
# "production" (+ an optional arg) means as an actual base URL.
#
# Replace WORKERS_SUBDOMAIN during project setup (see docs/deployment.md and
# /launch-project). Production domain and staging Worker name are read from
# `src/shared/app-config.ts` and `wrangler.jsonc`.

_RESOLVE_REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
_PROD_DOMAIN="$(sed -n 's/^export const PRODUCTION_DOMAIN = "\([^"]*\)";/\1/p' "${_RESOLVE_REPO_ROOT}/src/shared/app-config.ts" | head -n1)"
PRODUCTION_BASE_URL="https://${_PROD_DOMAIN}"
STAGING_WORKER="$(node -e '
  const fs = require("node:fs");
  const raw = fs.readFileSync(process.argv[1], "utf8")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/,(\s*[}\]])/g, "$1");
  console.log(JSON.parse(raw).env.staging.name);
' "${_RESOLVE_REPO_ROOT}/wrangler.jsonc")"
WORKERS_SUBDOMAIN="<account-subdomain>"

resolve_deployed_url() {
  local environment="$1" url_arg="${2:-}" known_version_id="${3:-}"

  if [[ "$environment" == "production" ]]; then
    echo "$PRODUCTION_BASE_URL"
    return 0
  fi

  if [[ "$url_arg" == "--latest" ]]; then
    local version_id="$known_version_id"
    if [[ -z "$version_id" ]]; then
      local version_json
      version_json=$(npx wrangler versions list --name "$STAGING_WORKER" --json 2>/dev/null || true)
      version_id=$(jq -r 'sort_by(.number) | last | .id // empty' <<<"$version_json")
    fi
    if [[ -z "$version_id" ]]; then
      echo "No versions found for $STAGING_WORKER — can't resolve --latest." >&2
      return 1
    fi
    echo "--latest resolved to version $version_id (this may not be the version your most recent push produced — pass the exact preview URL to be sure)" >&2
    echo "https://${version_id:0:8}-${STAGING_WORKER}.${WORKERS_SUBDOMAIN}.workers.dev"
    return 0
  fi

  if [[ -z "$url_arg" ]]; then
    echo "https://${STAGING_WORKER}.${WORKERS_SUBDOMAIN}.workers.dev"
    return 0
  fi

  # Accept a full page URL and reduce it to scheme+host.
  sed -E 's#^(https?://[^/]+).*#\1#' <<<"$url_arg"
}
