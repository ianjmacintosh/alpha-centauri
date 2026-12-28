import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_withFooter/privacy")({
  component: PrivacyPage,
});

function PrivacyPage() {
  return (
    <section className="stack">
      <h1>Privacy Policy</h1>
      <p>TODO: Add your privacy policy.</p>
    </section>
  );
}
