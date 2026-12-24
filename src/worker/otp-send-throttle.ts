import type { WorkerEnv } from "./env";

/**
 * App-owned rate limiting for outbound auth emails, complementing Better Auth's
 * per-IP limiter:
 *
 *  - Per target email: fixed window per normalised address (stops flooding one
 *    inbox from many IPs).
 *  - Global UTC daily cap: single app-wide counter guarding the shared Resend
 *    send quota across send-OTP and account-deletion emails. Uncapped on mock
 *    (`RESEND_API_KEY` absent) unless `SEND_OTP_DAILY_CAP` is explicitly set.
 *
 * Split into `peek*` (before Better Auth) and `record*` (only on HTTP 200) so
 * rejected requests never spend email budget.
 */

export const WINDOW_MS = 10 * 60 * 1000;

const MAX_PER_WINDOW = 5;

export const DEFAULT_DAILY_CAP = 90;

const DAY_MS = 24 * 60 * 60 * 1000;

export interface ThrottleStatus {
  allowed: boolean;
  /** Whole seconds until the window resets (0 when allowed). */
  retryAfter: number;
}

interface ThrottleRow {
  count: number;
  windowStart: number;
}

function utcDay(now: number): string {
  return new Date(now).toISOString().slice(0, 10);
}

function secondsToNextUtcMidnight(now: number): number {
  const d = new Date(now);
  const nextMidnight = Date.UTC(
    d.getUTCFullYear(),
    d.getUTCMonth(),
    d.getUTCDate() + 1,
  );
  return Math.max(Math.ceil((nextMidnight - now) / 1000), 1);
}

/**
 * Resolve the configured global daily cap. A positive integer in
 * `SEND_OTP_DAILY_CAP` always wins; otherwise defaults to `DEFAULT_DAILY_CAP`
 * when `resendApiKey` is present and `Infinity` when absent.
 */
export function resolveDailyCap(
  raw: string | undefined,
  resendApiKey: string | undefined,
): number {
  const n = Number(raw);
  if (Number.isInteger(n) && n > 0) return n;
  return resendApiKey ? DEFAULT_DAILY_CAP : Number.POSITIVE_INFINITY;
}

export async function peekOtpSendBudget(
  db: WorkerEnv["DB"],
  email: string,
  now: number = Date.now(),
): Promise<ThrottleStatus> {
  const row = await db
    .prepare(
      `SELECT "count", "windowStart" FROM "otpSendThrottle" WHERE "email" = ?1`,
    )
    .bind(email)
    .first<ThrottleRow>();

  if (!row) return { allowed: true, retryAfter: 0 };

  const windowActive = now - row.windowStart < WINDOW_MS;
  if (windowActive && row.count >= MAX_PER_WINDOW) {
    const secondsLeft = Math.ceil((row.windowStart + WINDOW_MS - now) / 1000);
    return { allowed: false, retryAfter: Math.max(secondsLeft, 1) };
  }
  return { allowed: true, retryAfter: 0 };
}

export async function recordOtpSend(
  db: WorkerEnv["DB"],
  email: string,
  now: number = Date.now(),
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO "otpSendThrottle" ("email", "count", "windowStart")
       VALUES (?1, 1, ?2)
       ON CONFLICT ("email") DO UPDATE SET
         "count" = CASE
           WHEN ?2 - "windowStart" >= ?3 THEN 1
           ELSE "count" + 1
         END,
         "windowStart" = CASE
           WHEN ?2 - "windowStart" >= ?3 THEN ?2
           ELSE "windowStart"
         END`,
    )
    .bind(email, now, WINDOW_MS)
    .run();

  await db
    .prepare(`DELETE FROM "otpSendThrottle" WHERE "windowStart" < ?1`)
    .bind(now - WINDOW_MS)
    .run();
}

export async function peekDailySendCap(
  db: WorkerEnv["DB"],
  cap: number,
  now: number = Date.now(),
): Promise<ThrottleStatus> {
  const row = await db
    .prepare(`SELECT "count" FROM "otpSendDaily" WHERE "day" = ?1`)
    .bind(utcDay(now))
    .first<{ count: number }>();

  if ((row?.count ?? 0) >= cap) {
    return { allowed: false, retryAfter: secondsToNextUtcMidnight(now) };
  }
  return { allowed: true, retryAfter: 0 };
}

export async function recordDailySend(
  db: WorkerEnv["DB"],
  now: number = Date.now(),
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO "otpSendDaily" ("day", "count") VALUES (?1, 1)
       ON CONFLICT ("day") DO UPDATE SET "count" = "count" + 1`,
    )
    .bind(utcDay(now))
    .run();

  await db
    .prepare(`DELETE FROM "otpSendDaily" WHERE "day" < ?1`)
    .bind(utcDay(now - 2 * DAY_MS))
    .run();
}
