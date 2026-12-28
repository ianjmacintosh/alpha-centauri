import type { WorkerEnv } from "./env";
import { WINDOW_MS } from "./otp-send-throttle";

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Prune expired auth, verification, and rate-limit rows in a single D1 batch.
 * Invoked by the Worker's daily `scheduled` cron trigger so cleanup never runs
 * on the interactive login hot path.
 */
export async function pruneExpiredAuthRows(
  db: WorkerEnv["DB"],
  now: number = Date.now(),
): Promise<void> {
  const nowIso = new Date(now).toISOString();
  const throttleCutoff = now - WINDOW_MS;
  const dailyCutoff = new Date(now - 2 * DAY_MS).toISOString().slice(0, 10);
  const rateLimitCutoff = now - DAY_MS;

  await db.batch([
    db.prepare('DELETE FROM "session" WHERE "expiresAt" < ?1').bind(nowIso),
    db
      .prepare('DELETE FROM "verification" WHERE "expiresAt" < ?1')
      .bind(nowIso),
    db
      .prepare('DELETE FROM "otpSendThrottle" WHERE "windowStart" < ?1')
      .bind(throttleCutoff),
    db.prepare('DELETE FROM "otpSendDaily" WHERE "day" < ?1').bind(dailyCutoff),
    db
      .prepare('DELETE FROM "rateLimit" WHERE "lastRequest" < ?1')
      .bind(rateLimitCutoff),
  ]);
}
