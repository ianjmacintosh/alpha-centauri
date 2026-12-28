import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_withFooter/about")({
  component: AboutPage,
});

function AboutPage() {
  return (
    <section className="stack">
      <h1>About</h1>
      <p>TODO: Describe this project.</p>
    </section>
  );
}
