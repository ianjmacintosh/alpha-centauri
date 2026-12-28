import { createFileRoute, Link } from "@tanstack/react-router";

export const Route = createFileRoute("/_withFooter/")({
  component: HomePage,
});

function HomePage() {
  const { email } = Route.useRouteContext();

  return (
    <section className="stack">
      <h1>text-alpha-centauri</h1>
      <p>
        Vite, React, TypeScript, TanStack Router, and Cloudflare Workers with D1
        and passwordless email-OTP authentication.
      </p>
      <p>
        {email ? (
          <Link to="/app">Go to app</Link>
        ) : (
          <Link to="/login">Sign in or create an account</Link>
        )}
      </p>
    </section>
  );
}
