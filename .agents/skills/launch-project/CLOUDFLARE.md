# Cloudflare MCP Provisioning Reference

Use the Cloudflare API MCP server (`https://mcp.cloudflare.com/mcp`) in Code Mode: call `search` to inspect exact request schemas in `spec.paths` before calling `execute` with `cloudflare.request(...)`.

## Required OAuth scopes

On Cloudflare's OAuth consent screen, **Minimal** only grants `user:read offline_access account:read` (enough for `whoami` and `GET /accounts`, not for Workers or D1). Either pick **Full access** or expand **Advanced → Edit base scopes** and paste one of the exact least-privilege lists below:

**Standard (Workers + D1 + Workers Builds + Custom Domains on existing zones):**

```text
user:read offline_access account:read workers-scripts.read workers-scripts.write workers-ci.read workers-ci.write workers-routes.read workers-routes.write d1.read d1.write zone.read
```

**With new apex domain setup (adds HTTPS/SSL settings, `disable_rum` Configuration Rule, and optional `www` → apex redirect):**

```text
user:read offline_access account:read workers-scripts.read workers-scripts.write workers-ci.read workers-ci.write workers-routes.read workers-routes.write d1.read d1.write zone.read zone-settings.read zone-settings.write config-settings.read config-settings.write dynamic-redirect.read dynamic-redirect.write dns.read dns.write
```

## 1. Resolve account, subdomain, and D1 databases

1. Call `execute` with `GET /accounts` to get the target `account_id` (the opaque `whoami` profile ID is not an account ID).
2. Read the account's `workers.dev` subdomain via `GET /accounts/{account_id}/workers/subdomain` (`result.subdomain` — used for `<account-subdomain>` in `src/worker/trusted-origins.ts` and `scripts/lib/resolve-deployed-url.sh`).
3. Create (or look up via `GET /accounts/{account_id}/d1/database`) the three isolated D1 databases via `POST /accounts/{account_id}/d1/database`:
   - `<app>-prod`
   - `<app>-stage`
   - `<app>-dev`
   Record each returned `uuid` into `wrangler.jsonc` under `env.production`, `env.staging`, and `env.dev`.
4. Use the `build_token_uuid` confirmed with the user in Step 2 from `GET /accounts/{account_id}/builds/tokens`. If none exists, ask the user to create one once in Cloudflare Dashboard → **Workers & Pages → Settings → Builds → API token**, then re-run this lookup.
5. Fetch the numeric GitHub owner and repository IDs via `gh`:
   ```sh
   gh api users/<owner> --jq .id
   gh api repos/<owner>/<repo> --jq .id
   ```

## 2. Create and connect the two Workers Builds projects

Production (`<app>`) and staging (`<app>-staging`) are **two separate Worker scripts** connected to the same GitHub repository so each has isolated runtime secrets and D1 bindings (see `docs/deployment.md`).

For each script (`<app>` and `<app>-staging`):

1. Check whether the Worker already exists via `GET /accounts/{account_id}/workers/scripts`. If not, create an initial placeholder Worker via `PUT /accounts/{account_id}/workers/scripts/{script_name}` (inspect exact multipart schema with `search`) so it has an immutable `script_tag`.
2. Configure `workers.dev` subdomain settings via `POST /accounts/{account_id}/workers/scripts/{script_name}/subdomain`:
   - `<app>` (production): `{"enabled": false, "previews_enabled": false}`
   - `<app>-staging`: `{"enabled": true, "previews_enabled": true}`
3. Read each Worker's `script_tag` from `GET /accounts/{account_id}/workers/scripts` (`id === <script_name>` → `.tag`).
4. Connect each Worker to `<owner>/<repo>` via `POST /accounts/{account_id}/builds/workers` (confirm exact schema with `search`):
   - **Production (`<app>`):**
     - `branch`: `"main"`
     - `production_settings.build_command`: `"npm run migrate:production && CLOUDFLARE_ENV=production npm run build"`
     - `production_settings.deploy_command`: `"npx wrangler deploy"`
     - `previews_enabled`: `false`
   - **Staging (`<app>-staging`):**
     - `branch`: a branch name that is never pushed to (e.g. `"staging-manual"`), or `"main"` if you want merges to auto-deploy to the long-lived staging host
     - `previews_enabled`: `true`
     - `previews_base_config.build_command`: `"npm run migrate:staging && CLOUDFLARE_ENV=staging npm run build"`
     - `previews_base_config.deploy_command`: `"npx wrangler versions upload"`

If the call returns a GitHub authorization error, verify the user added `<owner>/<repo>` to the **Cloudflare Workers and Pages** GitHub App in GitHub settings, then retry.

To inspect Preview build status and extract the Preview URL directly via MCP:

- `GET /accounts/{account_id}/builds/workers/{staging_script_tag}/previews` → locate the preview for branch `init-project` (`preview_id`)
- `GET /accounts/{account_id}/builds/workers/{staging_script_tag}/previews/{preview_id}/builds` → check `status` and `build_outcome`
- `GET /accounts/{account_id}/builds/builds/{build_uuid}/logs` → read build logs and `Preview URL:` line

## 3. Attach custom domain to production Worker

Use `search` + `execute` on `PUT /accounts/{account_id}/workers/domains` with the zone ID, hostname (`<custom-domain>`), service (`<app>`), and environment (`"production"`).

Confirm the domain appears in `GET /accounts/{account_id}/workers/domains`.

## 4. New apex domain zone settings (skip for existing subdomains)

Look up `zone_id` via `GET /zones?name=<apex-domain>`.

### Disable Cloudflare Web Analytics (RUM)

1. Check `GET /accounts/{account_id}/rum/site_info/list` for a site matching `<apex-domain>` or `zone_id`. If present, disable or delete it via `PUT`/`DELETE /accounts/{account_id}/rum/site_info/{site_id}`.
2. Add or verify a Zone Configuration Rule (`http_config_settings` phase in the zone Rulesets API) with `"disable_rum": true` for the zone.

### Enforce HTTPS and Automatic SSL/TLS

- `PATCH /zones/{zone_id}/settings/always_use_https` → `{"value": "on"}`
- Set `ssl_automatic_mode` → `"auto"` (or confirm it is already active).

### Optional: Redirect `www` to apex

Only if the user requested `www.<domain>` → `https://<domain>`:

1. Create a proxied `AAAA` DNS record for `www` pointing to `100::` (`proxied: true`) via `POST /zones/{zone_id}/dns_records` (skip if a `www` record already exists and ask before overwriting).
2. Add a Dynamic Redirect Rule in the `http_request_dynamic_redirect` ruleset phase matching `http.host eq "www.<domain>"` with a `301` redirect to `concat("https://<domain>", http.request.uri.path)` preserving query strings.
