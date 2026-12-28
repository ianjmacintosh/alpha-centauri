import {
  createFileRoute,
  Link,
  Outlet,
  redirect,
  useLocation,
  useNavigate,
} from "@tanstack/react-router";
import { useEffect } from "react";

import {
  clearCachedSession,
  getCachedSession,
  setCachedSession,
  type SessionUser,
} from "../utils/session-cache";
import { useSignOut } from "../utils/use-sign-out";

export const Route = createFileRoute("/_appShell")({
  beforeLoad: async ({ location }) => {
    const existing = getCachedSession();
    if (existing) {
      return existing;
    }
    const res = await fetch("/api/me").catch(() => null);
    if (!res || !res.ok) {
      throw redirect({
        to: "/login",
        search: { redirect: location.href },
      });
    }
    const me = (await res.json()) as SessionUser;
    setCachedSession(me);
    return me;
  },
  component: AppShell,
});

function AppShell() {
  const { email } = Route.useRouteContext();
  const navigate = useNavigate();
  const pathname = useLocation({ select: (loc) => loc.pathname });
  const { signOut, error } = useSignOut(clearCachedSession);

  useEffect(() => {
    let active = true;
    void fetch("/api/me")
      .then((res) => {
        if (!active) return;
        if (!res.ok) {
          clearCachedSession();
          void navigate({ to: "/login", search: { redirect: pathname } });
        }
      })
      .catch(() => {
        // Transient offline/network error — keep current view.
      });
    return () => {
      active = false;
    };
  }, [navigate, pathname]);

  return (
    <div className="page-shell">
      <header className="page-header">
        <Link to="/app">text-alpha-centauri</Link>
        <nav className="page-nav" aria-label="App">
          <Link to="/app">Home</Link>
          <Link to="/app/settings">Settings</Link>
          <span>{email}</span>
          <button type="button" onClick={() => void signOut()}>
            Log out
          </button>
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
