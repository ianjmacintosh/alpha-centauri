import { createFileRoute, Outlet } from "@tanstack/react-router";

import { PageShell } from "../components/PageShell";
import { useSignOut } from "../utils/use-sign-out";

/**
 * Shell for public pages (`/`, `/login`, `/about`, `/privacy`, `/terms`).
 * Reads the session resolved by `__root.tsx` so signed-in visitors see app
 * navigation without extra `/api/me` fetches.
 */
export const Route = createFileRoute("/_withFooter")({
  component: WithFooterLayout,
});

function WithFooterLayout() {
  const { session } = Route.useRouteContext();
  const { signOut, pending, error } = useSignOut();

  return (
    <PageShell
      email={session?.email ?? null}
      navLabel="Primary"
      appLinkLabel="App"
      signOutError={error}
      signingOut={pending}
      onSignOut={() => void signOut()}
    >
      <Outlet />
    </PageShell>
  );
}
