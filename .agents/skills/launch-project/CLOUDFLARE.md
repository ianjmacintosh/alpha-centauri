# Cloudflare MCP Provisioning Reference

Use the Cloudflare API MCP server (`https://mcp.cloudflare.com/mcp`) in Code Mode: call `search` to inspect exact request schemas in `spec.paths` before calling `execute` with `cloudflare.request(...)`.

## Required OAuth scopes

On Cloudflare's OAuth consent screen, **Minimal** only grants `user:read offline_access account:read` (enough for `whoami` and `GET /accounts`, not for Workers). Either pick **Full access** or expand **Advanced → Edit base scopes** and paste one of the exact least-privilege lists below:

**Standard (Workers + Workers Builds + Custom Domains on existing zones):**

```text
user:read offline_access account:read workers-scripts.read workers-scripts.write workers-ci.read workers-ci.write workers-routes.read workers-routes.write zone.read
```

**With new apex domain setup (adds HTTPS/SSL settings, `disable_rum` Configuration Rule, and optional `www` → apex redirect):**

```text
user:read offline_access account:read workers-scripts.read workers-scripts.write workers-ci.read workers-ci.write workers-routes.read workers-routes.write zone.read zone-settings.read zone-settings.write config-settings.read config-settings.write dynamic-redirect.read dynamic-redirect.write dns.read dns.write
```

*(If you also want to provision D1 databases via MCP later, append `d1.read d1.write`.)*

## 1. Resolve account and Worker identifiers

1. Call `execute` with `GET /accounts` to get the target `account_id` (the opaque `whoami` profile ID is not an account ID).
2. Check whether the Worker `<worker-name>` already exists via `GET /accounts/{account_id}/workers/scripts`. If it does not exist yet, create an initial placeholder Worker via Cloudflare MCP (`PUT /accounts/{account_id}/workers/scripts/{script_name}` — check exact multipart schema with `search`) or run `npx wrangler deploy` if Wrangler CLI is already authenticated. Creating it via MCP avoids needing a separate `wrangler login`; Workers Builds will overwrite it with the real Vite build on the first deploy.
3. Enable `workers.dev` preview URLs on the Worker script via `POST /accounts/{account_id}/workers/scripts/{script_name}/subdomain` with `{"enabled": true, "previews_enabled": true}` (Workers created via MCP default to `previews_enabled: false`, which causes `npx wrangler preview` to succeed with no active URLs).
4. Read the Worker's immutable `script_tag` from `GET /accounts/{account_id}/workers/scripts` (`id === <worker-name>` → `.tag`).
5. Use the `build_token_uuid` confirmed with the user in Step 2 from `GET /accounts/{account_id}/builds/tokens` (do not guess when multiple tokens exist). If none exists, ask the user to create one once in Cloudflare Dashboard → **Workers & Pages → Settings → Builds → API token**, then re-run this lookup.
6. Fetch the numeric GitHub owner and repository IDs via `gh`:
   ```sh
   gh api users/<owner> --jq .id
   gh api repos/<owner>/<repo> --jq .id
   ```

## 2. Connect Workers Builds and enable PR Previews

Ensure `wrangler.jsonc` includes `"preview_urls": true` and `"previews": {}` — `npx wrangler preview` errors without a `"previews"` block and omits preview URLs without `"preview_urls": true`.

Use `search` to confirm the exact schema for `POST /accounts/{account_id}/builds/workers`, then call `execute` with:

- `script_tag`: `<worker-tag>`
- `git_repository`:
  - `provider_type`: `"github"`
  - `provider_account_id`: `"<github-owner-id>"`
  - `provider_account_name`: `"<owner>"`
  - `repo_id`: `"<github-repo-id>"`
  - `repo_name`: `"<repo>"`
  - `branch`: `"main"`
- `production_settings`:
  - `build_command`: `"npm run build"`
  - `deploy_command`: `"npx wrangler deploy"`
  - `build_token_uuid`: `"<build-token-uuid>"`
- `previews_enabled`: `true`
- `previews_base_config`:
  - `build_command`: `"npm run build"`
  - `deploy_command`: `"npx wrangler preview"`
  - `build_token_uuid`: `"<build-token-uuid>"`

If the call returns a GitHub authorization error, verify the user added `<owner>/<repo>` to the **Cloudflare Workers and Pages** GitHub App in GitHub settings, then retry.

To inspect Preview build status and extract the Preview URL directly via MCP (useful if GitHub PR check/comment APIs are restricted):

- `GET /accounts/{account_id}/builds/workers/{script_tag}/previews` → locate the preview for branch `init-project` (`preview_id`)
- `GET /accounts/{account_id}/builds/workers/{script_tag}/previews/{preview_id}/builds` → check `status` and `build_outcome`
- `GET /accounts/{account_id}/builds/builds/{build_uuid}/logs` → read build logs and `Preview URL:` line

> **Preview isolation reminder:** When bindings such as D1 databases, KV, R2, or production secrets are added later, define a separate staging/preview environment in `wrangler.jsonc` and point preview deploys at it so PR previews do not touch production data.

## 3. Verify custom domain attachment

If the custom domain was not already bound via `wrangler.jsonc` `routes`, use `search` + `execute` on `PUT /accounts/{account_id}/workers/domains` with the zone ID, hostname, service (`<worker-name>`), and environment (`"production"`).

Confirm the domain appears in `GET /accounts/{account_id}/workers/domains`.

## 4. New apex domain zone settings (skip for existing subdomains)

Look up `zone_id` via `GET /zones?name=<apex-domain>`.

### Disable Cloudflare Web Analytics (RUM)

1. Check `GET /accounts/{account_id}/rum/site_info/list` for a site matching `<apex-domain>` or `zone_id`. If present, disable or delete it via `PUT`/`DELETE /accounts/{account_id}/rum/site_info/{site_id}`.
2. To guarantee the beacon script (`static.cloudflareinsights.com/beacon.min.js`) stays off even if RUM is toggled later, verify or add a Zone Configuration Rule (`http_config_settings` phase in the zone Rulesets API) with `"disable_rum": true` for the zone.

### Enforce HTTPS and Automatic SSL/TLS

Use `search` to verify exact zone setting endpoints, then set:

- `PATCH /zones/{zone_id}/settings/always_use_https` → `{"value": "on"}`
- Automatic SSL/TLS mode via the zone SSL automatic mode endpoint (`ssl_automatic_mode` → `"auto"`, or confirm it is already active).

### Optional: Redirect `www` to apex

Only if the user requested `www.<domain>` → `https://<domain>`:

1. Create a proxied `AAAA` DNS record for `www` pointing to `100::` (`proxied: true`) via `POST /zones/{zone_id}/dns_records` (skip if a `www` record already exists and ask before overwriting).
2. Add a Dynamic Redirect Rule in the `http_request_dynamic_redirect` ruleset phase matching `http.host eq "www.<domain>"` with a `301` redirect to `concat("https://<domain>", http.request.uri.path)` preserving query strings.
