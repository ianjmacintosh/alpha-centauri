import { defineConfig, devices } from "@playwright/test";

/**
 * `E2E_BASE_URL` switches the run from the local Worker to a deployed
 * environment: the base URL points there, the local `webServer` and D1
 * migration setup are skipped, and only `deployment-smoke.spec.ts` runs.
 * Unset, the full local suite runs against an isolated Worker on port 5174
 * and the deployment smoke spec is skipped.
 */
const DEPLOYED_TARGET = process.env.E2E_BASE_URL;

/** The per-run local Worker `scripts/e2e-server.sh` boots (not the 5173 dev server). */
const LOCAL_E2E_URL = "http://localhost:5174";

/**
 * See https://playwright.dev/docs/test-configuration.
 */
export default defineConfig({
  testDir: "./e2e",
  testIgnore: DEPLOYED_TARGET
    ? ["**/login.spec.ts", "**/example.spec.ts"]
    : "**/deployment-smoke.spec.ts",
  /* Run tests in files in parallel */
  fullyParallel: true,
  /* Fail the build on CI if you accidentally left test.only in the source code. */
  forbidOnly: !!process.env.CI,
  /* Retry on CI only */
  retries: process.env.CI ? 2 : 0,
  /* One worker everywhere, not just on CI. Parallel workers signing in at once
   * can overload the local dev server and cause flaky timeouts. */
  workers: 1,
  /* Reporter to use. See https://playwright.dev/docs/test-reporters */
  reporter: "html",
  /* Shared settings for all the projects below. See https://playwright.dev/docs/api/class-testoptions. */
  use: {
    baseURL: DEPLOYED_TARGET ?? LOCAL_E2E_URL,

    /* Collect trace when retrying the failed test. See https://playwright.dev/docs/trace-viewer */
    trace: "on-first-retry",
  },

  /*
   * Chromium only: every browser project would share one local webServer's
   * in-memory mock email sender and race on test state.
   */
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],

  /*
   * Boot a fresh local Worker (Vite + the Cloudflare plugin's Miniflare) for
   * every run, on its own port with its own empty state directory and freshly
   * applied D1 migrations — never the dev server on 5173.
   */
  webServer: DEPLOYED_TARGET
    ? undefined
    : {
        command: "scripts/e2e-server.sh",
        url: LOCAL_E2E_URL,
        reuseExistingServer: false,
        timeout: 120_000,
      },
});
