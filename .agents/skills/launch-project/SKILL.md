---
name: launch-project
description: Initialize a new Alpha Centauri project across GitHub, Cloudflare (via MCP), and application code through its first deployed PR.
disable-model-invocation: true
---

# Launch Project

Take a new project derived from `ianjmacintosh/alpha-centauri` from template to a live "Hello World" deployment with GitHub settings, Cloudflare Workers Builds + Previews, custom domain, and CI verified.

## Process

### 1. Inspect starting state and prerequisites

Check the current workspace before asking questions:

- Run `git remote -v` and `git branch --show-current` to determine which branch of this skill applies:
  - **Template repo (`ianjmacintosh/alpha-centauri`)**: step 3 creates and clones the new repo from this template before making any edits.
  - **Already-cloned new repo**: step 3 configures the existing remote repository in place.
- Verify `gh auth status` succeeds.
- Verify the Cloudflare MCP server (`https://mcp.cloudflare.com/mcp`) is connected **and** has sufficient OAuth scopes before making any changes:
  1. Call `whoami`, then call `execute` with `GET /accounts` to confirm an accessible `account_id`.
  2. Probe `GET /accounts/{account_id}/workers/scripts` and `GET /accounts/{account_id}/builds/tokens` (read-only). Baseline OAuth passes `whoami` and `GET /accounts` even when Workers scopes are missing.

If `gh` is not authenticated, stop and tell the user to authenticate (`gh auth login` locally, or connect the GitHub plugin in a remote environment).

If Cloudflare MCP is disconnected or either scope probe returns HTTP 403 / missing OAuth scope, stop immediately before creating any repository or branch, report the missing scopes listed in [`CLOUDFLARE.md`](./CLOUDFLARE.md), and tell the user to reconnect Cloudflare MCP with those permissions (in Antigravity: reconnect the Cloudflare plugin and start a new conversation; in Claude Code: run `/mcp`).

**Done when:** workspace mode (`template` vs `existing`), `gh auth status`, Cloudflare `account_id`, and read access to both `workers/scripts` and `builds/tokens` are all confirmed.

### 2. Review pre-launch prerequisites and gather project inputs

Before creating or modifying anything, review the pre-launch prerequisites from `README.md` and ask for project inputs in one concise prompt (skip anything already obvious from the repo name):

1. **Application slug / repo name** (lowercase, hyphenated — used in `package.json`, `wrangler.jsonc`, and the Worker name) and **display title** (for `index.html`).
2. **Short description** (1–2 sentences for `<meta name="description">` and OpenGraph/Twitter tags).
3. **Custom domain** (e.g., `app.example.com` or `example.com`), plus whether it is a **new apex domain** on Cloudflare or a **subdomain** on a zone already configured for HTTPS and Web Analytics.
4. **If new apex domain:** whether to redirect `www.<domain>` to the apex domain.
5. **Simple Analytics:** yes or no (optional).
6. **Workers Builds token** (from Step 1's `GET /accounts/{account_id}/builds/tokens` lookup):
   - If **1 token** exists, confirm using it.
   - If **multiple tokens** exist, list them by name and ask which one to use so there is no guesswork in Step 5.
   - If **0 tokens** exist, direct the user to create one in Cloudflare Dashboard → **Workers & Pages → Settings → Builds → API token** before continuing.
7. **Cloudflare GitHub App repository access:**
   - **If starting from an already-created repo:** confirm **Cloudflare Workers and Pages** has access to `<owner>/<repo>` at `https://github.com/settings/installations` (under **Configure → Repository access**) — or let the user add it now.
   - **If starting from the template repo:** remind the user that if the app is scoped to **Only select repositories**, they will need to add the new repo at `https://github.com/settings/installations` right after Step 3 creates it.

**Done when:** every project input is answered (or skipped), the Workers Builds `build_token_uuid` is chosen, and Cloudflare GitHub App access is either confirmed or noted for right after Step 3.

### 3. Configure GitHub

- **If starting from the template repo:** create the new repository from the default branch only and clone it:
  ```sh
  gh repo create <owner>/<repo> --template ianjmacintosh/alpha-centauri --public --clone
  ```
  (Ask public vs. private if the user did not specify; switch working directory into the cloned repo for all remaining steps. In remote agent environments whose GitHub App token is scoped to selected project repositories, `gh repo create --template` may create the repository on GitHub and then fail on GraphQL read-back — attach `<owner>/<repo>` to the project resources first, then `gh repo clone <owner>/<repo>`.)
- **Grant the Cloudflare Workers and Pages GitHub App access to `<owner>/<repo>`** (if not already confirmed in Step 2):
  - If the current GitHub token can call `PUT /user/installations/{installation_id}/repositories/{repository_id}` (fine-grained PAT with `installation_repositories:write` or classic `repo` PAT), add the repo automatically.
  - Otherwise, immediately after creating `<owner>/<repo>`, give the user the direct link `https://github.com/settings/installations` to add `<owner>/<repo>` under **Cloudflare Workers and Pages → Configure → Repository access**, and wait for confirmation before Step 5.
- **Restrict PR creation to collaborators only:**
  ```sh
  gh api -X PATCH repos/<owner>/<repo> -f pull_request_creation_policy=collaborators_only
  ```
- **Enforce Squash & Merge as the sole (default) merge strategy and auto-delete merged branches:**
  ```sh
  gh repo edit <owner>/<repo> \
    --enable-squash-merge \
    --enable-merge-commit=false \
    --enable-rebase-merge=false \
    --delete-branch-on-merge
  ```

**Done when:** repository exists, `pull_request_creation_policy` is `collaborators_only`, only squash merge is enabled, and Cloudflare's GitHub App can access the repo.

### 4. Initialize application code

1. Create and switch to the initialization branch:
   ```sh
   git checkout -b init-project
   ```
2. Run `npm install`. If `npm audit` reports fixable vulnerabilities, run `npm update` and include the updated `package-lock.json`.
3. Replace every occurrence of `text-alpha-centauri` in `package.json`, `wrangler.jsonc`, and `index.html` with the project slug / display title. Verify with a repo-wide search that no `text-alpha-centauri` placeholders remain outside `README.md`.
4. Update `index.html`:
   - Set `<title>`, `description`, `og:title`, `og:description`, `og:url`, `og:image`, `twitter:title`, `twitter:description`, and `twitter:image` to use the new title, description, and custom domain.
   - If the user opted in to Simple Analytics, add the Simple Analytics script tag before `</head>`.
5. Update `wrangler.jsonc`:
   - If the user provided a custom domain, add it under `routes` with `"custom_domain": true` so deployments bind it declaratively.
   - Ensure `"preview_urls": true` and `"previews": {}` are present (required by `npx wrangler preview` to publish active PR preview URLs).
6. Run formatting, static analysis, and tests until all pass (use `CI=true` so Vitest exits after one run instead of entering watch mode):
   ```sh
   npm run format
   npm run lint
   npm run typecheck
   CI=true npm test
   ```

**Done when:** zero `text-alpha-centauri` placeholders remain in app files, `index.html` metadata and `wrangler.jsonc` are updated, and `format`, `lint`, `typecheck`, and `test` all pass on `init-project`.

### 5. Provision Cloudflare via MCP

Read [`CLOUDFLARE.md`](./CLOUDFLARE.md) and execute its sequence using the Cloudflare MCP server (`search` and `execute`):

1. Ensure the Worker script exists (create an initial placeholder Worker via Cloudflare MCP, or run `npx wrangler deploy` if Wrangler is already authenticated) so it has a `script_tag`, and enable `previews_enabled: true` on its `workers.dev` subdomain so PR previews receive active URLs immediately.
2. Connect the Worker to `<owner>/<repo>` in **Workers Builds** using the `build_token_uuid` confirmed in Step 2, with production builds on `main` and **PR Previews enabled** (`previews_enabled: true`).
3. **Only if deploying to a new apex domain:** apply the zone settings in [`CLOUDFLARE.md`](./CLOUDFLARE.md) (disable Cloudflare Web Analytics / RUM, enforce HTTPS / Automatic SSL/TLS, and optionally add the `www` → apex redirect).

**Done when:** the Worker exists with preview URLs enabled, Workers Builds is connected to `<owner>/<repo>` with PR Previews enabled, custom domain is attached, and any requested new-domain zone settings are active.

### 6. Open PR, verify checks, and merge

1. Commit all changes on `init-project`, push the branch, and open a pull request:
   ```sh
   git push -u origin init-project
   gh pr create --title "Initialize <app-name>" --body "Initial project setup via /launch-project."
   ```
2. Confirm both GitHub Actions and the Cloudflare Preview build succeed:
   - Run `gh pr checks --watch`.
   - If `gh pr checks` returns HTTP 403 / `statusCheckRollup` not accessible by integration (common with repo-scoped GitHub App tokens), fall back to `gh run watch <run-id> --exit-status` for GitHub Actions and verify the Cloudflare Preview build directly via Cloudflare MCP (see [`CLOUDFLARE.md`](./CLOUDFLARE.md)).
3. Fetch the Cloudflare Preview URL (from the PR comment/check or the Preview build logs via Cloudflare MCP) and verify it returns HTTP 200 with the updated `<title>`.
4. Ask the user to confirm merging, then squash-merge:
   ```sh
   gh pr merge --squash --delete-branch
   ```
5. Verify the production URL responds HTTP 200 with the updated `<title>`.

**Done when:** the initialization PR is squash-merged to `main` and the production URL returns HTTP 200.

### 7. Offer follow-up design step

Report the live production URL, repository URL, and a brief summary of what was configured. Note the remaining creative steps from `README.md` (style guide: heading + body fonts, color scheme, primitive elements, motif) and ask whether the user wants to tackle those next (for example with `/grilling`) or jump straight into building features.
