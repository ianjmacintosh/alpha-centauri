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
 * Uses atomic conditional upserts (`reserve*`) *before* awaiting Better Auth /
 * Resend so concurrent bursts cannot race past the limit, and pairs them with
 * `refund*` when Better Auth rejects the request (non-200). Expired rows are
 * pruned by the daily cron job (`src/worker/cleanup.ts`), never on the login
 * hot path.
 */

export const WINDOW_MS = 10 * 60 * 1000;

export const MAX_PER_WINDOW = 5;

export const DEFAULT_DAILY_CAP = 90;

export interface ThrottleStatus {
  allowed: boolean;
  /** Whole seconds until the window resets (0 when allowed). */
  retryAfter: number;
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

/**
 * Atomically claim one slot from `email`'s per-window OTP budget.
 * Returns `{ allowed: true, retryAfter: 0 }` iff the slot was reserved.
 */
export async function reserveOtpSendBudget(
  db: WorkerEnv["DB"],
  email: string,
  now: number = Date.now(),
): Promise<ThrottleStatus> {
  const { meta } = await db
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
         END
       WHERE (?2 - "windowStart" >= ?3) OR ("count" < ?4)`,
    )
    .bind(email, now, WINDOW_MS, MAX_PER_WINDOW)
    .run();

  if (meta.changes > 0) {
    return { allowed: true, retryAfter: 0 };
  }

  const row = await db
    .prepare(`SELECT "windowStart" FROM "otpSendThrottle" WHERE "email" = ?1`)
    .bind(email)
    .first<{ windowStart: number }>();
  const secondsLeft = row
    ? Math.ceil((row.windowStart + WINDOW_MS - now) / 1000)
    : Math.ceil(WINDOW_MS / 1000);
  return { allowed: false, retryAfter: Math.max(secondsLeft, 1) };
}

/**
 * Release a previously reserved per-email slot when downstream sending failed
 * or was rejected by Better Auth.
 */
export async function refundOtpSendBudget(
  db: WorkerEnv["DB"],
  email: string,
  now: number = Date.now(),
): Promise<void> {
  await db
    .prepare(
      `UPDATE "otpSendThrottle"
       SET "count" = MAX("count" - 1, 0)
       WHERE "email" = ?1 AND ?2 - "windowStart" < ?3`,
    )
    .bind(email, now, WINDOW_MS)
    .run();
}

/**
 * Atomically claim one slot from the app-wide UTC daily outbound email cap.
 * Skips D1 completely when `cap` is uncapped (`Infinity`).
 */
export async function reserveDailySendCap(
  db: WorkerEnv["DB"],
  cap: number,
  now: number = Date.now(),
): Promise<ThrottleStatus> {
  if (!Number.isFinite(cap)) {
    return { allowed: true, retryAfter: 0 };
  }

  const { meta } = await db
    .prepare(
      `INSERT INTO "otpSendDaily" ("day", "count")
       VALUES (?1, 1)
       ON CONFLICT ("day") DO UPDATE SET "count" = "count" + 1
       WHERE "count" < ?2`,
    )
    .bind(utcDay(now), cap)
    .run();

  if (meta.changes > 0) {
    return { allowed: true, retryAfter: 0 };
  }

  return { allowed: false, retryAfter: secondsToNextUtcMidnight(now) };
}

/**
 * Release a previously reserved global daily slot when downstream sending
 * failed or was rejected by Better Auth.
 */
export async function refundDailySendCap(
  db: WorkerEnv["DB"],
  now: number = Date.now(),
): Promise<void> {
  await db
    .prepare(
      `UPDATE "otpSendDaily"
       SET "count" = MAX("count" - 1, 0)
       WHERE "day" = ?1`,
    )
    .bind(utcDay(now))
    .run();
}
