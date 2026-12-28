import {
  createFileRoute,
  Outlet,
  redirect,
  useRouter,
} from "@tanstack/react-router";

import { PageShell } from "../components/PageShell";
import { useSignOut } from "../utils/use-sign-out";

export const Route = createFileRoute("/_appShell")({
  beforeLoad: ({ context, location }) => {
    if (context.sessionUnavailable) {
      throw new Error("Could not check the current session.");
    }
    if (!context.session) {
      throw redirect({
        to: "/login",
        search: { redirect: location.href },
      });
    }
    return { email: context.session.email };
  },
  component: AppShell,
  errorComponent: AppShellError,
});

function AppShellError() {
  const router = useRouter();

  return (
    <main className="page-main stack">
      <p role="alert" className="error-text">
        We couldn&apos;t load this page. Check your connection and try again.
      </p>
      <div>
        <button type="button" onClick={() => void router.invalidate()}>
          Try again
        </button>
      </div>
    </main>
  );
}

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
