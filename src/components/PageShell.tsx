import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";

import { APP_NAME } from "../shared/app-config";

interface PageShellProps {
  email: string | null;
  navLabel: string;
  appLinkLabel?: string;
  signOutError: string;
  signingOut: boolean;
  onSignOut: () => void;
  children: ReactNode;
}

/**
 * Shared application shell (header, nav, main outlet, footer) used by both
 * public and authenticated layouts so chrome and branding live in one place.
 */
export function PageShell({
  email,
  navLabel,
  appLinkLabel = "App",
  signOutError,
  signingOut,
  onSignOut,
  children,
}: PageShellProps) {
  return (
    <div className="page-shell">
      <header className="page-header">
        <Link to={email ? "/app" : "/"}>{APP_NAME}</Link>
        <nav className="page-nav" aria-label={navLabel}>
          {email ? (
            <>
              <Link to="/app">{appLinkLabel}</Link>
              <Link to="/app/settings">Settings</Link>
              <span>{email}</span>
              <button type="button" disabled={signingOut} onClick={onSignOut}>
                {signingOut ? "Logging out…" : "Log out"}
              </button>
            </>
          ) : (
            <Link to="/login">Sign in</Link>
          )}
        </nav>
      </header>
      <main className="page-main">
        {signOutError ? (
          <p role="alert" className="error-text">
            {signOutError}
          </p>
        ) : null}
        {children}
      </main>
      <footer className="page-footer">
        <Link to="/about">About</Link>
        <Link to="/privacy">Privacy</Link>
        <Link to="/terms">Terms</Link>
      </footer>
    </div>
  );
}
