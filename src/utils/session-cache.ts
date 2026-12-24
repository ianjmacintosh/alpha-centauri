export interface SessionUser {
  email: string;
}

/**
 * Memoized `/api/me` response while navigating inside the authenticated shell,
 * avoiding a blocking round trip on every page switch. Cleared on sign-out or
 * when a background recheck detects an expired session.
 */
let cachedSession: SessionUser | null = null;

export function getCachedSession(): SessionUser | null {
  return cachedSession;
}

export function setCachedSession(session: SessionUser | null): void {
  cachedSession = session;
}

export function clearCachedSession(): void {
  cachedSession = null;
}
