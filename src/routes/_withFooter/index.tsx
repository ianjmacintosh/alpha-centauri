import { createFileRoute, Link } from "@tanstack/react-router";

import { APP_NAME } from "../../shared/app-config";

export const Route = createFileRoute("/_withFooter/")({
  component: HomePage,
});

function HomePage() {
  const { session } = Route.useRouteContext();

  return (
    <section className="stack">
      <h1>{APP_NAME}</h1>
      <p>
        Vite, React, TypeScript, TanStack Router, and Cloudflare Workers with D1
        and passwordless email-OTP authentication.
      </p>
      <p>
        {session ? (
          <Link to="/app">Go to app</Link>
        ) : (
          <Link to="/login">Sign in or create an account</Link>
        )}
      </p>
    </section>
  );
}
