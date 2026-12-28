/**
 * Active browser sessions for the signed-in user: list unexpired sessions and
 * remotely revoke any session other than the current one.
 */

const toIso = (value: string | number) => new Date(value).toISOString();

export interface BrowserSession {
  id: string;
  /** Human-readable browser/OS label, e.g. "Chrome on macOS". */
  device: string;
  current: boolean;
  signedInAt: string;
  lastActiveAt: string;
}

/** The user's unexpired sessions, most recently active first. */
export async function listSessions(
  db: D1Database,
  userId: string,
  currentSessionId: string,
  now = new Date(),
): Promise<BrowserSession[]> {
  const { results } = await db
    .prepare(
      'SELECT "id", "userAgent", "createdAt", "updatedAt", "expiresAt" FROM "session" WHERE "userId" = ?',
    )
    .bind(userId)
    .all<{
      id: string;
      userAgent: string | null;
      createdAt: string | number;
      updatedAt: string | number;
      expiresAt: string | number;
    }>();

  return results
    .filter((r) => new Date(r.expiresAt) > now)
    .map((r) => ({
      id: r.id,
      device: describeUserAgent(r.userAgent),
      current: r.id === currentSessionId,
      signedInAt: toIso(r.createdAt),
      lastActiveAt: toIso(r.updatedAt),
    }))
    .sort((a, b) => b.lastActiveAt.localeCompare(a.lastActiveAt));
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
