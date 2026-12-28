import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_appShell/app")({
  component: AppHome,
});

function AppHome() {
  const { email } = Route.useRouteContext();

  return (
    <section className="stack">
      <h1>Welcome</h1>
      <p>Signed in as {email}.</p>
    </section>
  );
}
