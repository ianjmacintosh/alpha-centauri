# Deployment: Environments, D1, Secrets & Verification

## Two Workers Builds Projects, One Repo

Production and staging are **two separate Cloudflare Workers Builds projects** — `<app>` and `<app>-staging` — each Git-connected to this repository and deploying independently.

Using two separate Workers projects isolates runtime secrets (`BETTER_AUTH_SECRET`, `RESEND_API_KEY`, `TURNSTILE_SECRET_KEY`) and D1 databases (`<app>-prod` vs `<app>-stage`) between environments, because Cloudflare Workers runtime secrets belong to a Worker script rather than a branch or preview version.

## Build Step (`CLOUDFLARE_ENV`)

Environment bindings are defined in `wrangler.jsonc` and selected at build time via `CLOUDFLARE_ENV`, set inline in each Workers Builds project's **Build command**:

- **Production (`<app>`):** `npm run migrate:production && CLOUDFLARE_ENV=production npm run build`
  - Deploy command: `npx wrangler deploy`
  - Production branch: `main` (disable non-production branch builds on this project)
- **Staging (`<app>-staging`):** `npm run migrate:staging && CLOUDFLARE_ENV=staging npm run build`
  - Version command: `npx wrangler versions upload`
  - Enable non-production branch builds (every pushed branch uploads an isolated preview version against `<app>-stage`)

Because `CLOUDFLARE_ENV` is passed inline in the Build command, everything else that varies per environment is resolved in-repo:

- **`VITE_TURNSTILE_SITE_KEY`** (`vite.config.ts`): resolved from `TURNSTILE_SITE_KEY_BY_ENV[CLOUDFLARE_ENV]` and baked into the client bundle via Vite `define`. Staging and local use Cloudflare's always-pass test key (`1x00000000000000000000AA`); replace `production` with your real site key (`0x4...`) before going live.
- **`TRUSTED_ORIGINS` & `ALLOWED_HOSTS`** (`src/worker/trusted-origins.ts`): resolved per build from `import.meta.env.CLOUDFLARE_ENV` so a production build trusts only production hosts, staging trusts only staging + preview hosts, and local trusts only `localhost:*`.
- **Runtime vars & secrets**: non-secrets live in `wrangler.jsonc` under `env.<env>.vars`; real secrets are set per Worker via `wrangler secret put <NAME> --name <worker>`.

## Environments

| Environment  | Workers Builds Project     | D1 Database   | `TEST_LOGIN_ENABLED` | Email Delivery                                                       |
| ------------ | -------------------------- | ------------- | -------------------- | -------------------------------------------------------------------- |
| `production` | `<app>`                    | `<app>-prod`  | unset (never set)    | Real Resend (`RESEND_API_KEY` required; fails closed 503 if absent)  |
| `staging`    | `<app>-staging`            | `<app>-stage` | `"true"`             | Mock by default (only set `RESEND_API_KEY` behind Cloudflare Access) |
| `dev`        | — (local Vite + remote D1) | `<app>-dev`   | `"true"`             | Mock (`RESEND_API_KEY` unset)                                        |
| `local`      | — (local Vite + Miniflare) | `<app>-local` | `"true"`             | Mock (`RESEND_API_KEY` unset)                                        |

## Secrets (Not Committed)

Set per Worker with Wrangler:

```bash
# Production
openssl rand -base64 32 | npx wrangler secret put BETTER_AUTH_SECRET --name <app>
npx wrangler secret put TURNSTILE_SECRET_KEY --name <app>
npx wrangler secret put RESEND_API_KEY --name <app>

# Staging (TURNSTILE_SECRET_KEY is already the always-pass test secret in wrangler.jsonc)
openssl rand -base64 32 | npx wrangler secret put BETTER_AUTH_SECRET --name <app>-staging
# Do NOT set a real RESEND_API_KEY on staging unless the workers.dev host is
# gated behind Cloudflare Access — staging uses Cloudflare's always-pass test
# Turnstile secret, so an open staging Worker with a live key is an open relay.
```

For local development, copy `.dev.vars.example` to `.dev.vars` (gitignored) and replace `BETTER_AUTH_SECRET` with `openssl rand -base64 32`.

## D1 Databases & Migrations

Run `scripts/setup-d1.sh` (or use `/launch-project` via Cloudflare MCP) to create `<app>-prod`, `<app>-stage`, and `<app>-dev` and write their `database_id`s into `wrangler.jsonc`.

Apply migrations:

```bash
npm run migrate:local
npm run migrate:staging
npm run migrate:production
```

## Email & Test Login

- **`RESEND_API_KEY` presence** chooses the email sender (`src/worker/email/sender.ts`): present → `ResendEmailSender` (sending from `EMAIL_FROM`), absent → `MockEmailSender`.
- **Production fail-closed guard:** Requests to `PRODUCTION_HOST` return HTTP `503` on send-OTP if `RESEND_API_KEY` is absent so sign-in can never silently swallow codes.
- **Fixed E2E test code:** When `TEST_LOGIN_ENABLED="true"` (`local`, `dev`, `staging`), any email containing `+e2e-test@` receives the fixed OTP `000000`. Production must never set `TEST_LOGIN_ENABLED`.
- **Rate limits:** Send-OTP is guarded by three layers: per-IP (3 / 60s via Better Auth D1 `rateLimit`), per-email (5 / 10m via `otpSendThrottle`), and a global UTC daily cap (`SEND_OTP_DAILY_CAP`, defaulting to 90 when `RESEND_API_KEY` is present and uncapped on mock).

## Post-Deploy Verification

Run the one-shot deployment health check (requires `CLOUDFLARE_API_TOKEN` with Workers Scripts read + D1 read):

```bash
npm run verify:staging -- <preview-url>
npm run verify:staging -- --latest
npm run verify:production
```

Run the real-browser Turnstile smoke test against staging:

```bash
npm run test:e2e -- staging
npm run test:e2e -- staging <preview-url>
npm run test:e2e -- staging --latest
```
