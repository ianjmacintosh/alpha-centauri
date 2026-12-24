import { createFileRoute, Link, Outlet } from "@tanstack/react-router";

import { clearCachedSession } from "../utils/session-cache";
import { useSignOut } from "../utils/use-sign-out";

/**
 * Shell for public pages (`/`, `/login`, `/about`, `/privacy`, `/terms`).
 * Resolves the session once in `beforeLoad` so signed-in visitors see app
 * navigation instead of a signed-out header.
 */
export const Route = createFileRoute("/_withFooter")({
  // Avoid hiding the Turnstile widget behind a pending fallback.
  pendingMs: 1000,
  pendingComponent: () => null,
  beforeLoad: async () => {
    const res = await fetch("/api/me").catch(() => null);
    if (!res || !res.ok) {
      return { email: null as string | null };
    }
    const { email } = (await res.json()) as { email: string };
    return { email };
  },
  component: WithFooterLayout,
});

function WithFooterLayout() {
  const { email } = Route.useRouteContext();
  const { signOut, error } = useSignOut(clearCachedSession);

  return (
    <div className="page-shell">
      <header className="page-header">
        <Link to={email ? "/app" : "/"}>text-alpha-centauri</Link>
        <nav className="page-nav" aria-label="Primary">
          {email ? (
            <>
              <Link to="/app">App</Link>
              <Link to="/app/settings">Settings</Link>
              <span>{email}</span>
              <button type="button" onClick={() => void signOut()}>
                Log out
              </button>
            </>
          ) : (
            <Link to="/login">Sign in</Link>
          )}
        </nav>
      </header>
      <main className="page-main">
        {error ? (
          <p role="alert" className="error-text">
            {error}
          </p>
        ) : null}
        <Outlet />
      </main>
      <footer className="page-footer">
        <Link to="/about">About</Link>
        <Link to="/privacy">Privacy</Link>
        <Link to="/terms">Terms</Link>
      </footer>
    </div>
  );
}
