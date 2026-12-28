import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";

import { PageShell } from "../components/PageShell";
import { useSignOut } from "../utils/use-sign-out";

export const Route = createFileRoute("/_appShell")({
  beforeLoad: ({ context, location }) => {
    if (!context.session) {
      throw redirect({
        to: "/login",
        search: { redirect: location.href },
      });
    }
    return { email: context.session.email };
  },
  component: AppShell,
});

function AppShell() {
  const { email } = Route.useRouteContext();
  const { signOut, pending, error } = useSignOut();

  return (
    <PageShell
      email={email}
      navLabel="App"
      appLinkLabel="Home"
      signOutError={error}
      signingOut={pending}
      onSignOut={() => void signOut()}
    >
      <Outlet />
    </PageShell>
  );
}
