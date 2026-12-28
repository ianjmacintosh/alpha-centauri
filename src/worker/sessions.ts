import type { BrowserSession } from "../shared/types";

export type { BrowserSession };

/**
 * Active browser sessions for the signed-in user: list unexpired sessions and
 * remotely revoke any session other than the current one.
 */

const toIso = (value: string | number) => new Date(value).toISOString();

/** The user's unexpired sessions, most recently active first. */
export async function listSessions(
  db: D1Database,
  userId: string,
  currentSessionId: string,
  now = new Date(),
): Promise<BrowserSession[]> {
  const { results } = await db
    .prepare(
      'SELECT "id", "userAgent", "createdAt", "updatedAt", "expiresAt" ' +
        'FROM "session" WHERE "userId" = ?1 AND "expiresAt" > ?2 ' +
        'ORDER BY "updatedAt" DESC',
    )
    .bind(userId, now.toISOString())
    .all<{
      id: string;
      userAgent: string | null;
      createdAt: string | number;
      updatedAt: string | number;
      expiresAt: string | number;
    }>();

  return results.map((r) => ({
    id: r.id,
    device: describeUserAgent(r.userAgent),
    current: r.id === currentSessionId,
    signedInAt: toIso(r.createdAt),
    lastActiveAt: toIso(r.updatedAt),
  }));
}

/** Revoke one of the user's sessions. Returns `false` if none matched. */
export async function endSession(
  db: D1Database,
  userId: string,
  sessionId: string,
): Promise<boolean> {
  const { meta } = await db
    .prepare('DELETE FROM "session" WHERE "id" = ? AND "userId" = ?')
    .bind(sessionId, userId)
    .run();
  return meta.changes > 0;
}

const BROWSERS: [RegExp, string][] = [
  [/Edg\//, "Edge"],
  [/Firefox\/|FxiOS\//, "Firefox"],
  [/Chrome\/|CriOS\//, "Chrome"],
  [/Safari\//, "Safari"],
];

const SYSTEMS: [RegExp, string][] = [
  [/iPhone/, "iPhone"],
  [/iPad/, "iPad"],
  [/Android/, "Android"],
  [/Mac OS X|Macintosh/, "macOS"],
  [/Windows/, "Windows"],
  [/CrOS/, "ChromeOS"],
  [/Linux/, "Linux"],
];

/** "Chrome on macOS" from a User-Agent; "Unknown browser" if unrecognized. */
export function describeUserAgent(userAgent: string | null): string {
  const ua = userAgent ?? "";
  const browser = BROWSERS.find(([pattern]) => pattern.test(ua))?.[1];
  const system = SYSTEMS.find(([pattern]) => pattern.test(ua))?.[1];
  if (browser && system) return `${browser} on ${system}`;
  return browser ?? system ?? "Unknown browser";
}
