# Alpha Centauri

A full-stack starting point for Vite + React + TypeScript applications hosted on Cloudflare Workers with D1, TanStack Router, passwordless email-OTP authentication, Turnstile bot protection, and isolated staging/production environments.

## Benefits

- Dev container ready to build and deploy anywhere, isolated from your personal machine
- React 19, TypeScript, TanStack Router, and Hono gateway Worker wired through `@cloudflare/vite-plugin`
- Multi-environment `wrangler.jsonc` (`production`, `staging`, `dev`, `local`) with isolated Cloudflare D1 databases and migrations
- Passwordless email-OTP signup/login (Better Auth + Kysely + D1), active session management, and emailed account deletion confirmation
- Fail-closed Cloudflare Turnstile bot protection, per-environment CSRF/host allowlists, and three-tier rate limiting (per-IP, per-email, global UTC daily cap)
- Resend + in-memory mock email abstraction keyed on `RESEND_API_KEY` presence, plus `+e2e-test@` fixed-code local/staging test login
- Unit tests + real `workerd`/D1 Worker tests (`@cloudflare/vitest-pool-workers` + MSW) + isolated Playwright E2E and post-deploy verification scripts
- Formatting, linting, type checking, unit/Worker tests, and E2E baked into GitHub Actions

> **Take notes as you go through these steps. When you complete the steps, you can return to this repo (`ianjmacintosh/alpha-centauri`) to smooth out those rough edges. But do that later. Right now, build something great.**

## Quick Start (AI Agent)

This repo includes a [`/launch-project`](.agents/skills/launch-project/SKILL.md) agent skill and a [`.mcp.json`](.mcp.json) configured for Cloudflare's official hosted MCP server so an AI agent can handle the GitHub, Cloudflare (Workers, D1, Workers Builds, custom domain), and initial code setup for you.

### 1. One-Time Account Setup

Do this once for your GitHub and Cloudflare accounts:

- **Cloudflare GitHub App ([GitHub App Installations](https://github.com/settings/installations)):**
  - Under **Cloudflare Workers and Pages → Configure → Repository access**, either grant **All repositories** once (zero per-project friction) or note that **Only select repositories** requires adding each new repo before launching.
- **Reusable Workers Builds token:**
  - In Cloudflare Dashboard → **Workers & Pages → Settings → Builds → API token**, make sure you have a single clearly named token you want to reuse across projects (or know which existing token you prefer when prompted).
- **Connect GitHub and Cloudflare to your agent:**
  - **Remote agent environment (recommended — e.g. Antigravity):**
    1. Connect the **GitHub** plugin and the official **Cloudflare** plugin (`cloudflare/skills`, which includes the Cloudflare MCP server).
    2. On Cloudflare's OAuth consent screen, do **not** leave it on **Minimal** (or **Read-only**). Either select **Full access**, or expand **Advanced → Edit base scopes** and paste the least-privilege scope list from [`CLOUDFLARE.md`](.agents/skills/launch-project/CLOUDFLARE.md#required-oauth-scopes) (including `d1.read d1.write`).
  - **Local dev container (optional alternative — Claude Code):**
    1. Open `alpha-centauri` (or a new repo created from this template) in a dev container (see [my dev container article](https://www.ianjmacintosh.com/articles/make-a-dev-container/)).
    2. Authenticate `gh auth login` and `claude`.
    3. Approve the `cloudflare` server declared in [`.mcp.json`](.mcp.json), then run `/mcp` in Claude Code to complete Cloudflare OAuth with the scopes above.

### 2. Pre-Launch Checklist (Per Project)

Before running `/launch-project` on a new app:

- [ ] **Create the repo from template:** Click **Use this template → Create a new repository** on `ianjmacintosh/alpha-centauri` (default branch only) — _or skip this and let `/launch-project` create it for you_.
- [ ] **Grant Cloudflare GitHub App access _(if scoped to selected repos)_:** While you're in GitHub, open [Applications → Installations](https://github.com/settings/installations) → **Cloudflare Workers and Pages → Configure** and add your new repository.
- [ ] **Have your project details ready:**
  - App slug / display title and 1–2 sentence description
  - Custom domain (subdomain on an existing Cloudflare zone, or new apex domain + optional `www` redirect) and your Cloudflare `workers.dev` account subdomain
  - Whether you want Simple Analytics (`yes`/`no`)
  - Which Workers Builds token to use (if your Cloudflare account has multiple)
  - Optional (can be configured right after first deploy): production Turnstile site/secret key pair and Resend API key + verified sender domain

### 3. Run `/launch-project`

Open a conversation on your new repo (or `ianjmacintosh/alpha-centauri`) and invoke `/launch-project`. It verifies GitHub auth and Cloudflare OAuth scopes, walks through the pre-launch prerequisites and project inputs up front, and handles:

- **GitHub:** creating the repo from template (if needed), restricting PR creation to collaborators only, enforcing Squash & Merge as the default merge strategy, and confirming **Cloudflare Workers and Pages** GitHub App access.
- **Cloudflare D1 & Workers (via MCP):** creating the three D1 databases (`<app>-prod`, `<app>-stage`, `<app>-dev`), provisioning the two Workers (`<app>` and `<app>-staging`), connecting both to GitHub via Workers Builds (`CLOUDFLARE_ENV=production` / `CLOUDFLARE_ENV=staging`), attaching your custom domain, and applying any new-apex-domain zone settings.
- **Application code:** creating the `init-project` branch, running `npm install`, replacing `text-alpha-centauri` / `text-alpha-centauri.example.com` / `<account-subdomain>` placeholders across configs, Worker files, scripts, routes, and `index.html`, recording the D1 `database_id`s in `wrangler.jsonc`, and running formatting, linting, type checking, unit/Worker tests, and E2E tests.
- **Secrets & first deploy:** setting `BETTER_AUTH_SECRET` (and production `TURNSTILE_SECRET_KEY` + `RESEND_API_KEY` when ready), opening the PR, verifying GitHub Actions + Cloudflare staging preview, squash-merging to `main`, and confirming the live production site loads.

### 4. Design & Style Guide

Once your app is live:

1. Create a style guide
2. Pick fonts: 1 heading font, 1 body text font
3. Pick a color scheme
4. Define primitive design elements like buttons, links, headings
5. If a motif arises, use it

## Development

### Local Development Setup

One-time, after cloning:

```bash
npm install
cp .dev.vars.example .dev.vars
```

Replace `BETTER_AUTH_SECRET` in `.dev.vars` with a generated secret (`openssl rand -base64 32`), then apply local D1 migrations:

```bash
npm run migrate:local
npm run dev
```

Notes for local development:

- **No `.env` file is needed.** `npm run dev` runs with `CLOUDFLARE_ENV=local`, which resolves Cloudflare's always-pass Turnstile test site key in `vite.config.ts`.
- **Mock email & test login:** Without `RESEND_API_KEY`, outbound emails use `MockEmailSender` (in-memory, never logs OTPs). Sign in locally using any `+e2e-test@` address (for example `you+e2e-test@resend.dev`) with the fixed code `000000` (enabled by `TEST_LOGIN_ENABLED="true"` in `wrangler.jsonc`'s `local`/`dev`/`staging` envs — never `production`).
- **Use `http://localhost:<port>`:** Session cookies are always `Secure`, which browsers allow on `localhost` but reject on plain HTTP LAN IPs.

### Common Commands

```bash
npm run dev                 # Local Vite + Cloudflare Worker on Miniflare (port 5173)
npm run build               # Vite build (with TanStack Router codegen) + tsc -b
npm run format              # Prettier write
npm run lint                # ESLint
npm run typecheck           # TypeScript composite build check
npm run test:unit -- run    # Unit + real workerd/D1 Worker integration tests
npm run test:e2e            # Local Playwright E2E suite (isolated port 5174 + fresh D1)
npm run test:e2e -- staging # Browser Turnstile smoke test against staging
npm run verify:staging -- --latest
npm run verify:production
```

### Dev Container Basics

```sh
cat /etc/hostname                    # Inside container: get container ID
docker ps                            # On host: list containers
docker exec -it <container_id> bash  # On host: open a shell in the container
```

## Deployment & Verification

See [`docs/deployment.md`](docs/deployment.md) for the complete architecture and runbook:

- **Two Workers Builds projects (`<app>` and `<app>-staging`):** Preview branches deploy under `<app>-staging` (`CLOUDFLARE_ENV=staging`, `<app>-stage` D1) so PR previews never touch production data or secrets. Merges to `main` deploy `<app>` (`CLOUDFLARE_ENV=production`, `<app>-prod` D1).
- **D1 setup wizard:** Run `scripts/setup-d1.sh` if setting up databases manually without Cloudflare MCP.
- **Health checks:** Run `npm run verify:staging -- <preview-url>` (or `--latest`) and `npm run verify:production` to verify bindings, migrations, secrets, the Turnstile gate, and the baked client site key in one pass.
