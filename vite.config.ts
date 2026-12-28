import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { cloudflare } from "@cloudflare/vite-plugin";
import { tanstackRouter } from "@tanstack/router-plugin/vite";

/** Cloudflare's documented always-pass Turnstile test site key. */
export const TEST_TURNSTILE_SITE_KEY = "1x00000000000000000000AA";

/**
 * Public Cloudflare Turnstile SITE keys, one per `CLOUDFLARE_ENV`. Safe to
 * commit: replace `production` with your real production site key once you
 * create a Turnstile widget for your custom domain (see docs/deployment.md).
 * Staging and local keep Cloudflare's always-pass test key. This map is the
 * source of truth baked into the client bundle — it replaces Cloudflare
 * dashboard Build variables that can be dropped silently.
 */
export const TURNSTILE_SITE_KEY_BY_ENV: Record<string, string> = {
  // TODO: Replace with your real production Turnstile site key (0x4...).
  production: TEST_TURNSTILE_SITE_KEY,
  staging: TEST_TURNSTILE_SITE_KEY,
  local: TEST_TURNSTILE_SITE_KEY,
};

/** Matches Cloudflare's documented Turnstile test site keys (1x/2x/3x000...). */
export function isTestTurnstileSiteKey(siteKey: string): boolean {
  return /^[123]x0{10,}[A-Za-z0-9]{2}$/.test(siteKey);
}

/**
 * The Turnstile site key to bake into this build. An explicit
 * `VITE_TURNSTILE_SITE_KEY` in the environment wins (e.g. CI e2e); then the
 * per-`CLOUDFLARE_ENV` map; then the local default. Never returns empty.
 */
export function resolveTurnstileSiteKey(
  env: Record<string, string | undefined>,
): string {
  return (
    env.VITE_TURNSTILE_SITE_KEY ||
    TURNSTILE_SITE_KEY_BY_ENV[env.CLOUDFLARE_ENV ?? "local"] ||
    TURNSTILE_SITE_KEY_BY_ENV.local
  );
}

/**
 * Guard production builds against accidentally shipping Cloudflare's test
 * Turnstile site key. Opt out temporarily for a pre-Turnstile initial deploy
 * with `ALLOW_TEST_TURNSTILE_KEY=1`.
 */
export function assertSafeProductionTurnstileKey(
  env: Record<string, string | undefined>,
  siteKey: string,
): void {
  if (
    env.CLOUDFLARE_ENV === "production" &&
    isTestTurnstileSiteKey(siteKey) &&
    env.ALLOW_TEST_TURNSTILE_KEY !== "1"
  ) {
    throw new Error(
      "Refusing production build with Cloudflare's test Turnstile site key. " +
        "Replace TURNSTILE_SITE_KEY_BY_ENV.production in vite.config.ts with " +
        "your real 0x4... site key (or set ALLOW_TEST_TURNSTILE_KEY=1 for an " +
        "initial pre-Turnstile deploy).",
    );
  }
}

// https://vite.dev/config/
export default defineConfig(({ command }) => {
  const turnstileSiteKey = resolveTurnstileSiteKey(process.env);
  if (command === "build") {
    assertSafeProductionTurnstileKey(process.env, turnstileSiteKey);
  }

  return {
    // Bake the resolved Turnstile site key and CLOUDFLARE_ENV in at build time,
    // so each Workers Builds project's Build command only needs `CLOUDFLARE_ENV`
    // (see docs/deployment.md).
    define: {
      "import.meta.env.VITE_TURNSTILE_SITE_KEY":
        JSON.stringify(turnstileSiteKey),
      "import.meta.env.CLOUDFLARE_ENV": JSON.stringify(
        process.env.CLOUDFLARE_ENV ?? null,
      ),
    },
    plugins: [
      {
        name: "inject-turnstile-meta",
        transformIndexHtml(html) {
          return html.replace(
            "</head>",
            `    <meta name="turnstile-site-key" content="${turnstileSiteKey}" />\n  </head>`,
          );
        },
      },
      tanstackRouter({ target: "react", autoCodeSplitting: true }),
      react(),
      cloudflare({
        // `scripts/e2e-server.sh` points the e2e server at its own state
        // directory, so it never shares local D1 files with a dev server.
        persistState: process.env.CLOUDFLARE_PERSIST_DIR
          ? { path: process.env.CLOUDFLARE_PERSIST_DIR }
          : true,
      }),
    ],
  };
});
