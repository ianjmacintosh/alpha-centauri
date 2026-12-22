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

### 2. Gather project inputs

Ask the user for the following in one concise prompt (skip anything already obvious from the repo name):

1. **Application slug / repo name** (lowercase, hyphenated — used in `package.json`, `wrangler.jsonc`, and the Worker name) and **display title** (for `index.html`).
2. **Short description** (1–2 sentences for `<meta name="description">` and OpenGraph/Twitter tags).
3. **Custom domain** (e.g., `app.example.com` or `example.com`), plus whether it is a **new apex domain** on Cloudflare or a **subdomain** on a zone already configured for HTTPS and Web Analytics.
4. **If new apex domain:** whether to redirect `www.<domain>` to the apex domain.
5. **Simple Analytics:** yes or no (optional).

**Done when:** every input above is answered or explicitly skipped by the user.

### 3. Configure GitHub

- **If starting from the template repo:** create the new repository from the default branch only and clone it:
  ```sh
  gh repo create <owner>/<repo> --template ianjmacintosh/alpha-centauri --public --clone
  ```
  (Ask public vs. private if the user did not specify; switch working directory into the cloned repo for all remaining steps.)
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
- **Grant the Cloudflare Workers and Pages GitHub App access to `<owner>/<repo>`:**
  - If the current GitHub token can call `PUT /user/installations/{installation_id}/repositories/{repository_id}` (fine-grained PAT with `installation_repositories:write` or classic `repo` PAT), add the repo automatically.
  - Otherwise, if the Cloudflare GitHub App is scoped to selected repositories, give the user the direct link `https://github.com/settings/installations` to add `<owner>/<repo>` under **Cloudflare Workers and Pages → Configure → Repository access**, and wait for confirmation before step 5.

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
5. If the user provided a custom domain, add it to `wrangler.jsonc` under `routes` with `"custom_domain": true` so deployments bind it declaratively.
6. Run formatting, static analysis, and tests until all pass:
   ```sh
   npm run format
   npm run lint
   npm run typecheck
   npm test
   ```

**Done when:** zero `text-alpha-centauri` placeholders remain in app files, `index.html` metadata and `wrangler.jsonc` are updated, and `format`, `lint`, `typecheck`, and `test` all pass on `init-project`.

### 5. Provision Cloudflare via MCP

Read [`CLOUDFLARE.md`](./CLOUDFLARE.md) and execute its sequence using the Cloudflare MCP server (`search` and `execute`):

1. Ensure the Worker script exists (create an initial Worker via Cloudflare MCP, or run `npx wrangler deploy` if Wrangler is already authenticated) so it has a `script_tag`.
2. Connect the Worker to `<owner>/<repo>` in **Workers Builds** with production builds on `main` and **PR Previews enabled** (`previews_enabled: true`).
3. **Only if deploying to a new apex domain:** apply the zone settings in [`CLOUDFLARE.md`](./CLOUDFLARE.md) (disable Cloudflare Web Analytics / RUM, enforce HTTPS / Automatic SSL/TLS, and optionally add the `www` → apex redirect).

**Done when:** the Worker exists, Workers Builds is connected to `<owner>/<repo>` with PR Previews enabled, custom domain is attached, and any requested new-domain zone settings are active.

### 6. Open PR, verify checks, and merge

1. Commit all changes on `init-project`, push the branch, and open a pull request:
   ```sh
   git push -u origin init-project
   gh pr create --title "Initialize <app-name>" --body "Initial project setup via /launch-project."
   ```
2. Watch CI checks (`gh pr checks --watch`) and confirm both GitHub Actions and the Cloudflare Preview build succeed.
3. Fetch the Cloudflare Preview URL from the PR comment/check and verify it returns HTTP 200 with the updated `<title>`.
4. Ask the user to confirm merging, then squash-merge:
   ```sh
   gh pr merge --squash --delete-branch
   ```
5. Verify the production URL responds HTTP 200 with the updated `<title>`.

**Done when:** the initialization PR is squash-merged to `main` and the production URL returns HTTP 200.

### 7. Offer follow-up design step

Report the live production URL, repository URL, and a brief summary of what was configured. Note the remaining creative steps from `README.md` (style guide: heading + body fonts, color scheme, primitive elements, motif) and ask whether the user wants to tackle those next (for example with `/grilling`) or jump straight into building features.
