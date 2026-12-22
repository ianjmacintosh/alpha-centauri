# Alpha Centauri

This project is designed as a starting point for Vite projects hosted on Cloudflare

## Benefits

- Dev container immediately ready to build and deploy anywhere; all your project's stuff isolated from your personal system
- React with TypeScript immediately available
- Vite already configured with Cloudflare plugin
- HMR dev server running in a container, reachable from the container's host machine
- Instantly ready for end-to-end testing (Playwright), Chrome already installed
- Formatting, linting, and type checking all available locally and baked into GitHub Actions for all new pull requests
- Automatic preview environments deployed via Cloudflare

> **Take notes as you go through these steps. When you complete the steps, you can return to this repo (ianjmacintosh/alpha-centauri) to smooth out those rough edges. But do that later. Right now, build something great.**

## Quick Start (AI Agent)

This repo includes a [`/launch-project`](.agents/skills/launch-project/SKILL.md) agent skill and a [`.mcp.json`](.mcp.json) configured for Cloudflare's official hosted MCP server so an AI agent can handle the GitHub, Cloudflare, and initial code setup for you.

### 1. One-Time Account Setup

Do this once for your GitHub and Cloudflare accounts:

- **Cloudflare GitHub App ([GitHub App Installations](https://github.com/settings/installations)):**
  - Under **Cloudflare Workers and Pages → Configure → Repository access**, either grant **All repositories** once (zero per-project friction) or note that **Only select repositories** requires adding each new repo before launching.
- **Reusable Workers Builds token:**
  - In Cloudflare Dashboard → **Workers & Pages → Settings → Builds → API token**, make sure you have a single clearly named token you want to reuse across projects (or know which existing token you prefer when prompted).
- **Connect GitHub and Cloudflare to your agent:**
  - **Remote agent environment (recommended — e.g. Antigravity):**
    1. Connect the **GitHub** plugin and the official **Cloudflare** plugin (`cloudflare/skills`, which includes the Cloudflare MCP server).
    2. On Cloudflare's OAuth consent screen, do **not** leave it on **Minimal** (or **Read-only**). Either select **Full access**, or expand **Advanced → Edit base scopes** and paste the least-privilege scope list from [`CLOUDFLARE.md`](.agents/skills/launch-project/CLOUDFLARE.md#required-oauth-scopes).
  - **Local dev container (optional alternative — Claude Code):**
    1. Open `alpha-centauri` (or a new repo created from this template) in a dev container (see [my dev container article](https://www.ianjmacintosh.com/articles/make-a-dev-container/)).
    2. Authenticate `gh auth login` and `claude`.
    3. Approve the `cloudflare` server declared in [`.mcp.json`](.mcp.json), then run `/mcp` in Claude Code to complete Cloudflare OAuth with the scopes above (or add `https://mcp.cloudflare.com/mcp` manually via `claude mcp add --transport http cloudflare https://mcp.cloudflare.com/mcp`).

### 2. Pre-Launch Checklist (Per Project)

Before running `/launch-project` on a new app:

- [ ] **Create the repo from template:** Click **Use this template → Create a new repository** on `ianjmacintosh/alpha-centauri` (default branch only) — _or skip this and let `/launch-project` create it for you_.
- [ ] **Grant Cloudflare GitHub App access _(if scoped to selected repos)_:** While you're in GitHub, open [Applications → Installations](https://github.com/settings/installations) → **Cloudflare Workers and Pages → Configure** and add your new repository.
- [ ] **Have your project details ready:**
  - App slug / display title and 1–2 sentence description
  - Custom domain (subdomain on an existing Cloudflare zone, or new apex domain + optional `www` redirect)
  - Whether you want Simple Analytics (`yes`/`no`)
  - Which Workers Builds token to use (if your Cloudflare account has multiple)

### 3. Run `/launch-project`

Open a conversation on your new repo (or `ianjmacintosh/alpha-centauri`) and invoke `/launch-project`. It verifies GitHub auth and Cloudflare OAuth scopes, walks through the pre-launch prerequisites and project inputs up front, and handles:

- **GitHub:** creating the repo from template (if needed), restricting PR creation to collaborators only, enforcing Squash & Merge as the default merge strategy, and confirming **Cloudflare Workers and Pages** GitHub App access.
- **Application code:** creating the `init-project` branch, running `npm install` (and `npm update` if audit reports fixable vulnerabilities), replacing `text-alpha-centauri` placeholders, updating `index.html` metadata/OpenGraph tags, configuring custom domain routing and previews in `wrangler.jsonc`, and running formatting, linting, type checking, and tests.
- **Cloudflare (via MCP):** provisioning the Worker (with preview URLs enabled), connecting Workers Builds to GitHub with PR preview environments enabled, attaching your custom domain, and (for new apex domains) enforcing HTTPS/Automatic SSL/TLS, disabling Cloudflare Web Analytics, and optionally redirecting `www` to apex.
- **First deploy:** opening the PR, verifying GitHub Actions + Cloudflare Preview, squash-merging to `main`, and confirming the live production site loads.

### 4. Design & style guide

Once "Hello World" is live:

1. Create a style guide
2. Pick fonts: 1 heading font, 1 body text font
3. Pick a color scheme relying on one of the main four brands
4. Define primitive design elements like buttons, links, headings
5. If a motif arises, use it

<details>
<summary>Manual Quick Start (without an AI agent)</summary>

Your quick start steps split by platform concern:

- GitHub
- Cloudflare
- Application Code

### Manual: GitHub

#### Create a new repository

- Pick a name
- Start with a template: `alpha-centauri`
- Do not include all branches

#### Update GitHub extension permission

In your GitHub user settings, you'll find an extension for Cloudflare:

1. Go to your GitHub [user settings](https://github.com/settings/profile)
2. [Applications](https://github.com/settings/installations)
3. Next to "Cloudflare Workers and Pages" click **Configure** (you may need to authenticate with MFA)
4. Repository access > Only select repositories > Pick your new repo
5. Save

#### Block PRs from random people

- In your repo: Settings
- Features > Pull requests > Pull request permissions "Creation allowed by: Collaborators only"

#### Set default merge strategy to "Squash & Merge"

- In your repo: Settings > General > Pull Requests, disable merge commits and rebase merging so only **Allow squash merging** remains enabled (or run `gh repo edit --enable-squash-merge --enable-merge-commit=false --enable-rebase-merge=false --delete-branch-on-merge`).

### Manual: Cloudflare

1. **Create a new Cloudflare Application:** Build > Compute > Workers & Pages > Create Application > Continue with GitHub > select your repo > ensure "Builds for non-production branches" is checked > verify the app loads.
2. **Hook up your custom domain:** In the application's **Domains** tab under "Custom Domains and Routes", click **+ Add Domain** and add your domain.
3. **Optional — Point WWW to apex:** Only needed if you bought a new domain for this project.
4. **Disable web analytics:** Follow [my article](https://www.ianjmacintosh.com/articles/disabling-cloudflare-web-analytics/) (skip for subdomains on a domain where this is already done).
5. **Point HTTP to HTTPS:** For a new Cloudflare domain, go to SSL/TLS > Overview > under "Encryption Mode" choose **Automatic SSL/TLS (recommended)** > Save (skip for subdomains that already redirect).
6. **Create preview environments:** In Workers **Settings** > **Build**, check "Builds for non-production branches" under "Branch Control", and ensure your repository is selected under "Git repository" so Cloudflare comments on pull requests with preview environment info.

### Manual: Application Code

1. Prepare to work in a dev container (see [my article](https://www.ianjmacintosh.com/articles/make-a-dev-container/)).
2. Switch to a new branch: `git checkout -b init-project`
3. Install dependencies: `npm install` (run `npm update` and commit `package-lock.json` if vulnerability warnings appear).
4. Authenticate with GitHub CLI (`gh auth login`) and Claude (`claude`).
5. Verify Matt Pocock's skills are installed. In Claude, try `/grilling`.
6. Find all `text-alpha-centauri` and replace with your application name.
7. Update `index.html` metadata/OpenGraph data with better shareables.
8. Optional: Add analytics using Simple Analytics.
9. Open a Pull Request, ensure tests pass, and squash-merge.

</details>

## Development

### Dev Container Basics

Get the ID of your current container (run within your dev container):

```sh
cat /etc/hostname
```

Get the ID of all containers (run on your container host):

```sh
docker ps
```

Open a terminal session from your local system to your dev container:

```sh
docker exec -it <container_id> bash
```

## Deployment

### Deploying to Preview Environments

This project was intended to work with GitHub and Cloudflare to deploy each branch associated with a pull request to `main` to a new preview environment.

> **DANGER**: By default, your preview environments **may leak sensitive production data**
>
> Preview environments automatically bind to production resources (D1 databases, environment vars & secrets)
>
> To override this behavior, you will need to define new resources and associate them with a named environment in your `wrangler.jsonc`
>
> Then you may update your "Build configuration" card to use a "Version command" such as `npx wrangler versions upload --env staging`
>
> Learn more about [Wrangler Environments](https://developers.cloudflare.com/workers/wrangler/environments/)

### Deploying to Production

This project was intended to work with GitHub and Cloudflare to deploy all changes merged to `main` to production.
