# Migrations

Numbered SQL migration files applied to each Cloudflare D1 database with
`wrangler d1 migrations apply`.

- `0001_better_auth_core_schema.sql` — Better Auth core tables (`user`,
  `session`, `account`, `verification`) for `better-auth@1.7.30`. Both
  `emailOTP` codes and `user.deleteUser` confirmation tokens use the
  `verification` table. Treat this migration as frozen; add a new numbered
  migration if a future Better Auth upgrade changes the schema.
- `0002_send_otp_rate_limiting.sql` — Better Auth's `rateLimit` table
  (per-IP/path) plus `otpSendThrottle` (per-email fixed window) and
  `otpSendDaily` (app-wide UTC daily outbound email cap).
- `0003_indexes_for_cleanup_and_throttles.sql` — Indexes on expiration and
  window timestamps (`session`, `verification`, `otpSendThrottle`, `rateLimit`)
  to keep active-session queries and daily scheduled cleanup fast.

## Conventions

- Name files `NNNN_short_description.sql`, zero-padded and applied in order.
- Write any SQLite trigger's `BEGIN` and `END` in uppercase — D1's remote API
  requires uppercase delimiters to parse the trigger body as one statement.
- D1 has no multi-statement transactions. Keep migrations small and, where
  possible, individually re-runnable.

## Applying migrations

See [`docs/deployment.md`](../docs/deployment.md). In short:

```bash
npm run migrate:local
npm run migrate:staging
npm run migrate:production
```
