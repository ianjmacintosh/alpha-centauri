import { expect, test } from "@playwright/test";

import { TEST_EMAILS } from "../test/emails";

/**
 * Opt-in post-deploy smoke test for the Turnstile integration against a
 * deployed staging environment (`npm run test:e2e -- staging`).
 *
 * Verifies the Turnstile widget renders with a real site key, solves a
 * challenge (staging uses Cloudflare's always-pass test keys), and the Worker
 * verifies the token and issues a code.
 */
const BASE_URL = process.env.E2E_BASE_URL;

test.describe("deployed Turnstile smoke", () => {
  test.skip(!BASE_URL, "set E2E_BASE_URL to a deployed environment to run");

  test("the /login widget renders and a code can be sent", async ({ page }) => {
    const consoleErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });

    await page.goto("/login");
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();

    expect(
      consoleErrors.some((t) =>
        t.includes("VITE_TURNSTILE_SITE_KEY is not set"),
      ),
      "widget has no site key — check TURNSTILE_SITE_KEY_BY_ENV in vite.config.ts",
    ).toBe(false);

    await page.getByLabel("Email address").fill(TEST_EMAILS.deploySmoke);
    const sendButton = page.getByRole("button", { name: "Send Code" });
    await expect(sendButton).toBeEnabled({ timeout: 20_000 });
    await sendButton.click();

    await expect(page.getByLabel("Six-digit code")).toBeVisible({
      timeout: 15_000,
    });
  });
});
