import { createRootRoute, Outlet } from "@tanstack/react-router";

import { fetchCurrentSession } from "../utils/session";

export const Route = createRootRoute({
  // Avoid hiding the Turnstile widget behind a pending fallback.
  pendingMs: 1000,
  pendingComponent: () => null,
  beforeLoad: ({ abortController }) =>
    fetchCurrentSession(abortController.signal),
  component: Outlet,
});
