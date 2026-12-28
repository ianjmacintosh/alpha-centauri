import type { SessionUser } from "../shared/types";

/**
 * Fetch the current authenticated user from `/api/me`, returning `null` when
 * signed out or unreachable. Used once per navigation in `__root.tsx` so all
 * layouts share a single, non-cached server truth with no module-level state.
 */
export async function fetchCurrentSession(
  signal?: AbortSignal,
): Promise<SessionUser | null> {
  try {
    const res = await fetch("/api/me", { signal });
    if (!res.ok) return null;
    return (await res.json()) as SessionUser;
  } catch {
    return null;
  }
}
