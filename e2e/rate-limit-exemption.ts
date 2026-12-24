import type { Page } from "@playwright/test";

import { E2E_RATE_LIMIT_EXEMPT_IP } from "../src/worker/rate-limit-exemption";

const RATE_LIMITED_PATHS = [
  "**/api/auth/email-otp/send-verification-otp",
  "**/api/auth/delete-user",
];

/**
 * Tag rate-limited auth requests from `page` with the local e2e-exempt IP so
 * Playwright specs don't flake on per-IP / per-email 429s. Scoped to those
 * exact paths so Turnstile requests to `challenges.cloudflare.com` are untouched.
 */
export async function exemptFromRateLimits(page: Page): Promise<void> {
  for (const path of RATE_LIMITED_PATHS) {
    await page.route(
      path,
      (route) =>
        void route.continue({
          headers: {
            ...route.request().headers(),
            "cf-connecting-ip": E2E_RATE_LIMIT_EXEMPT_IP,
          },
        }),
    );
  }
}
