import { createRootRoute, Outlet } from "@tanstack/react-router";

import { fetchCurrentSession } from "../utils/session";

export const Route = createRootRoute({
  // Avoid hiding the Turnstile widget behind a pending fallback.
  pendingMs: 1000,
  pendingComponent: () => null,
  beforeLoad: async ({ abortController }) => {
    const session = await fetchCurrentSession(abortController.signal);
    return { session };
  },
  component: Outlet,
});
