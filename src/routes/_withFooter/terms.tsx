import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_withFooter/terms")({
  component: TermsPage,
});

function TermsPage() {
  return (
    <section className="stack">
      <h1>Terms of Service</h1>
      <p>TODO: Add your terms of service.</p>
    </section>
  );
}
