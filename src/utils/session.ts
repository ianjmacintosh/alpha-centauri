import type { SessionUser } from "../shared/types";

export interface SessionState {
  session: SessionUser | null;
  /** True when `/api/me` gave no usable answer, so sign-in state is unknown. */
  sessionUnavailable: boolean;
}

/**
 * Resolve the current user from `/api/me`. Only a 401 means signed out; network
 * failures and server errors are reported separately so callers don't mistake
 * them for a lost session. Used once per navigation in `__root.tsx`.
 */
export async function fetchCurrentSession(
  signal?: AbortSignal,
): Promise<SessionState> {
  try {
    const res = await fetch("/api/me", { signal });
    if (res.status === 401) return { session: null, sessionUnavailable: false };
    if (res.ok) {
      const session = (await res.json()) as SessionUser;
      return { session, sessionUnavailable: false };
    }
  } catch {
    // Offline, aborted, or malformed response: fall through to "unavailable".
  }
  return { session: null, sessionUnavailable: true };
}
