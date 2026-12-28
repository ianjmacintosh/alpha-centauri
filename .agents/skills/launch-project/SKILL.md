---
name: launch-project
description: Initialize a new Alpha Centauri project across GitHub, Cloudflare (Workers, D1, Workers Builds via MCP), and application code through its first deployed PR.
disable-model-invocation: true
---

# Launch Project

Take a new project derived from `ianjmacintosh/alpha-centauri` from template to a live multi-environment deployment (production + staging Workers Builds projects, isolated D1 databases, custom domain, auth/Turnstile config, and CI verified).

## Process

### 1. Inspect starting state and prerequisites

Check the current workspace before asking questions:

- Run `git remote -v` and `git branch --show-current` to determine which branch of this skill applies:
  - **Template repo (`ianjmacintosh/alpha-centauri`)**: step 3 creates and clones the new repo from this template before making any edits.
  - **Already-cloned new repo**: step 3 configures the existing remote repository in place.
- Verify `gh auth status` succeeds.
- Verify the Cloudflare MCP server (`https://mcp.cloudflare.com/mcp`) is connected **and** has sufficient OAuth scopes before making any changes:
  1. Call `whoami`, then call `execute` with `GET /accounts` to confirm an accessible `account_id`.
  2. Probe `GET /accounts/{account_id}/workers/scripts`, `GET /accounts/{account_id}/builds/tokens`, and `GET /accounts/{account_id}/d1/database` (read-only).

If `gh` is not authenticated, stop and tell the user to authenticate (`gh auth login` locally, or connect the GitHub plugin in a remote environment).

If Cloudflare MCP is disconnected or any scope probe returns HTTP 403 / missing OAuth scope, stop immediately before creating any repository or branch, report the missing scopes listed in [`CLOUDFLARE.md`](./CLOUDFLARE.md), and tell the user to reconnect Cloudflare MCP with those permissions.

**Done when:** workspace mode (`template` vs `existing`), `gh auth status`, Cloudflare `account_id`, and read access to `workers/scripts`, `builds/tokens`, and `d1/database` are all confirmed.

### 2. Review pre-launch prerequisites and gather project inputs

Before creating or modifying anything, review the pre-launch prerequisites from `README.md` and ask for project inputs in one concise prompt (skip anything already obvious from the repo name):

1. **Application slug / repo name** (lowercase, hyphenated — used in `package.json`, `wrangler.jsonc`, Worker names, and D1 database names) and **display title** (for `index.html` and email templates).
2. **Short description** (1–2 sentences for `<meta name="description">` and OpenGraph/Twitter tags).
3. **Custom domain** (e.g., `app.example.com` or `example.com`), plus whether it is a **new apex domain** on Cloudflare or a **subdomain** on a zone already configured for HTTPS and Web Analytics.
4. **If new apex domain:** whether to redirect `www.<domain>` to the apex domain.
5. **Simple Analytics:** yes or no (optional).
6. **Workers Builds token** (from Step 1's `GET /accounts/{account_id}/builds/tokens` lookup):
   - If **1 token** exists, confirm using it.
   - If **multiple tokens** exist, list them by name and ask which one to use.
   - If **0 tokens** exist, direct the user to create one in Cloudflare Dashboard → **Workers & Pages → Settings → Builds → API token** before continuing.
7. **Cloudflare GitHub App repository access:**
   - **If starting from an already-created repo:** confirm **Cloudflare Workers and Pages** has access to `<owner>/<repo>` at `https://github.com/settings/installations`.
   - **If starting from the template repo:** remind the user that if the app is scoped to **Only select repositories**, they will need to add the new repo right after Step 3 creates it.
8. **Optional production auth/email keys** (can be added right after first deploy if not ready yet):
   - Production Turnstile site key (`0x4...`) for `vite.config.ts`
   - Verified `From:` email address (`noreply@<custom-domain>`) for `src/worker/email/sender.ts`

Also look up the account's `workers.dev` subdomain via Cloudflare MCP (`GET /accounts/{account_id}/workers/subdomain`) so you do not have to ask the user for `<account-subdomain>`.

**Done when:** every project input is answered (or skipped), `workers.dev` subdomain and `build_token_uuid` are known, and Cloudflare GitHub App access is confirmed or noted for Step 3.

### 3. Configure GitHub

- **If starting from the template repo:** create the new repository from the default branch only and clone it:
  ```sh
  gh repo create <owner>/<repo> --template ianjmacintosh/alpha-centauri --public --clone
  ```
  (Ask public vs. private if not specified; switch working directory into the cloned repo for all remaining steps. In remote agent environments with repo-scoped GitHub App tokens, attach `<owner>/<repo>` to the project resources after creating, then `gh repo clone <owner>/<repo>`.)
- **Grant the Cloudflare Workers and Pages GitHub App access to `<owner>/<repo>`** if not already confirmed in Step 2.
- **Restrict PR creation to collaborators only:**
  ```sh
  gh api -X PATCH repos/<owner>/<repo> -f pull_request_creation_policy=collaborators_only
  ```
- **Enforce Squash & Merge as the sole merge strategy and auto-delete merged branches:**
  ```sh
  gh repo edit <owner>/<repo> \
    --enable-squash-merge \
    --enable-merge-commit=false \
    --enable-rebase-merge=false \
    --delete-branch-on-merge
  ```

**Done when:** repository exists, `pull_request_creation_policy` is `collaborators_only`, only squash merge is enabled, and Cloudflare's GitHub App can access the repo.

### 4. Provision Cloudflare D1 databases & Workers via MCP

Read [`CLOUDFLARE.md`](./CLOUDFLARE.md) and execute its sequence using the Cloudflare MCP server (`search` and `execute`):

1. **Create the three D1 databases** (`<app>-prod`, `<app>-stage`, `<app>-dev`) via `POST /accounts/{account_id}/d1/database` (or look up existing UUIDs if already present) and capture their `uuid`s for `wrangler.jsonc`.
2. **Ensure both Worker scripts exist** (`<app>` for production and `<app>-staging` for staging/previews):
   - On `<app>` (production): disable `workers.dev` (`{"enabled": false, "previews_enabled": false}`) once the custom domain is attached.
   - On `<app>-staging`: enable `workers.dev` and previews (`{"enabled": true, "previews_enabled": true}`).
3. **Connect both Workers to `<owner>/<repo>` in Workers Builds** using the confirmed `build_token_uuid`:
   - `<app>` (production): `branch: "main"`, `build_command: "npm run migrate:production && CLOUDFLARE_ENV=production npm run build"`, `deploy_command: "npx wrangler deploy"`, `previews_enabled: false`.
   - `<app>-staging`: `previews_enabled: true`, `build_command: "npm run migrate:staging && CLOUDFLARE_ENV=staging npm run build"`, `deploy_command: "npx wrangler versions upload"`.
4. **Attach the custom domain** to `<app>` (production).
5. **Only if deploying to a new apex domain:** apply the zone settings in [`CLOUDFLARE.md`](./CLOUDFLARE.md) (disable Cloudflare Web Analytics / RUM, enforce HTTPS / Automatic SSL/TLS, and optional `www` → apex redirect).

**Done when:** all three D1 database UUIDs are known, both Workers exist and are connected in Workers Builds with their per-env Build commands, custom domain is attached, and any new-domain zone settings are active.

### 5. Initialize application code

1. Create and switch to the initialization branch:
   ```sh
   git fetch origin && git checkout -b init-project origin/main
   git branch --unset-upstream
   ```
2. Run `npm install`. If `npm audit` reports fixable vulnerabilities, run `npm update` and include the updated `package-lock.json`.
3. Create `.dev.vars` locally (`cp .dev.vars.example .dev.vars`) for local E2E testing (never commit `.dev.vars`).
4. Replace all template placeholders across the codebase:
   - `text-alpha-centauri` → `<app-slug>` in `package.json`, `wrangler.jsonc`, `index.html`, `src/worker/email/sender.ts` (`APP_NAME` → display title), `src/routes/_withFooter.tsx`, `src/routes/_withFooter/index.tsx`, `src/routes/_appShell.tsx`, `test/fixtures/spa/index.html`, `scripts/with-test-lock.sh`, `scripts/e2e-server.sh`, `scripts/setup-d1.sh`, `scripts/verify-deployment.sh`, `scripts/lib/resolve-deployed-url.sh`.
   - `text-alpha-centauri.example.com` → `<custom-domain>` in `src/worker/trusted-origins.ts`, `src/worker/email/sender.ts` (`EMAIL_FROM`), and `scripts/lib/resolve-deployed-url.sh`.
   - `<account-subdomain>` → the Cloudflare `workers.dev` account subdomain in `src/worker/trusted-origins.ts` and `scripts/lib/resolve-deployed-url.sh`.
   - Placeholder D1 UUIDs (`00000000-0000-0000-0000-000000000001..3`) → the real D1 UUIDs from Step 4 in `wrangler.jsonc`.
   - If the user provided a production Turnstile site key (`0x4...`), set `TURNSTILE_SITE_KEY_BY_ENV.production` in `vite.config.ts`.
   - Verify with a repo-wide search that no `text-alpha-centauri` or `<account-subdomain>` placeholders remain outside `README.md` and `.agents/skills/launch-project/`.
5. Update `index.html` `<title>`, `description`, OpenGraph/Twitter tags, and optional Simple Analytics script.
6. Run formatting, static analysis, build, unit/Worker tests, and local E2E tests until all pass:
   ```sh
   npm run format
   npm run lint
   npm run build
   CI=true npm run test:unit -- run
   npm run test:e2e
   ```

**Done when:** zero template placeholders remain in app files, D1 UUIDs and hosts are wired, and `format`, `lint`, `build`, `test:unit`, and `test:e2e` all pass on `init-project`.

### 6. Set runtime secrets, open PR, verify, and merge

1. Remind the user to set the required runtime secrets on both Workers (or run `wrangler secret put` if Wrangler is authenticated):
   - `<app>-staging`: `BETTER_AUTH_SECRET` (and optionally `RESEND_API_KEY`)
   - `<app>` (production): `BETTER_AUTH_SECRET`, `TURNSTILE_SECRET_KEY`, and `RESEND_API_KEY` (note: production sign-in intentionally fails closed with HTTP 503 until `TURNSTILE_SECRET_KEY` and `RESEND_API_KEY` are set)
2. Commit all changes on `init-project`, push the branch, and open a pull request:
   ```sh
   git push -u origin init-project
   gh pr create --title "Initialize <app-name>" --body "Initial project setup via /launch-project."
   ```
3. Confirm GitHub Actions and the `<app>-staging` preview build succeed (`gh pr checks --watch`, or `gh run watch` + Cloudflare MCP preview logs).
4. Verify the staging preview URL loads HTTP 200 (and optionally run `npm run test:e2e -- staging <preview-url>` and `npm run verify:staging -- <preview-url>`).
5. Ask the user to confirm merging, then squash-merge:
   ```sh
   gh pr merge --squash --delete-branch
   ```
6. Verify the production URL responds HTTP 200 with the updated `<title>`.

**Done when:** the initialization PR is squash-merged to `main` and the production URL returns HTTP 200.

### 7. Offer follow-up design step

Report the live production URL, staging Worker URL, repository URL, and any remaining secret setup (`TURNSTILE_SECRET_KEY`, `RESEND_API_KEY`, or production Turnstile site key in `vite.config.ts`). Note the remaining creative steps from `README.md` (style guide: heading + body fonts, color scheme, primitive elements, motif) and ask what the user wants to tackle next.
