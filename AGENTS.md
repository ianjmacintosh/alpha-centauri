## Code Contribution

Every task gets its own branch cut from `origin/main` (not local `main`):

```bash
git fetch origin && git checkout -b <branch> origin/main
git branch --unset-upstream
```

Before every commit, run:

```bash
npm run format
npm run lint
npm run typecheck
```

## Project Initialization

If `package.json`, `wrangler.jsonc`, or `src/worker/trusted-origins.ts` still contains `text-alpha-centauri` placeholders and the user asks to initialize, set up, or launch the project, point them to `/launch-project` and the Pre-Launch Checklist in `README.md`.

## Dev Server & Resource Hygiene

- Check whether a dev server is already running on port `5173` before starting another one. If you start one yourself, capture its exact PID and stop only that PID when finished — never kill processes by broad name pattern (`pkill -f vite`, `pkill -f wrangler`, `killall node`).
- `npm run dev`, `npm run build`, `npm run typecheck`, and test scripts run through `scripts/memory-guard.sh`, which stops orphaned `workerd` processes and refuses to start with under 1.5 GB RAM available. Don't bypass it.

## Testing

- Tests must only send email to an address defined in `TEST_EMAILS` (`test/emails.ts`), all of which live on the non-deliverable `resend.dev` sink domain. Never write a literal recipient email in a test.
- Run tests through `npm run test:unit -- run` and `npm run test:e2e` (never bare `npx vitest` / `npx playwright test`) so concurrent runs queue behind `scripts/with-test-lock.sh`.

## Logging

Never log a credential — not in `console.*`, thrown error messages, or structured log fields:

- One-time sign-in codes (OTPs), account-deletion URLs/tokens, and full email bodies.
- Session tokens, session cookies, and raw `Cookie` / `Authorization` header values.
- `BETTER_AUTH_SECRET`, `TURNSTILE_SECRET_KEY`, `RESEND_API_KEY`, or any other API key/secret.

Log only identifiers and outcomes (e.g., email address or user id, status code, "sent" / "rejected").
