import { expect, test, type Page } from "@playwright/test";

import { E2E_RATE_LIMIT_EXEMPT_IP } from "../src/worker/rate-limit-exemption";

/**
 * Cloudflare's documented dummy token accepted by the always-pass test secret
 * in local/CI runs so specs that need a signed-in user don't wait for the
 * browser Turnstile widget on every test.
 */
const DUMMY_TURNSTILE_TOKEN = "XXXX.DUMMY.TOKEN.XXXX";

function authHeaders(): Record<string, string> {
  const { baseURL } = test.info().project.use;
  if (!baseURL) throw new Error("sign-in helpers need the project's baseURL");
  return {
    // Better Auth rejects an auth POST without a trusted Origin.
    origin: new URL(baseURL).origin,
    "cf-connecting-ip": E2E_RATE_LIMIT_EXEMPT_IP,
  };
}

/** Have the Worker email `email` a sign-in code (fixed `000000` for `+e2e-test@`). */
export async function sendSignInCode(page: Page, email: string): Promise<void> {
  const sendCode = () =>
    page.request.post("/api/auth/email-otp/send-verification-otp", {
      headers: {
        ...authHeaders(),
        "x-turnstile-token": DUMMY_TURNSTILE_TOKEN,
      },
      data: { email, type: "sign-in" },
    });
  let send = await sendCode();
  if (send.status() === 403) send = await sendCode();
  expect(send.status(), "send-verification-otp status").toBe(200);
}

/**
 * Sign `page`'s browser context in as `email` (must contain `+e2e-test@`) and
 * navigate to `/app`.
 */
export async function signIn(page: Page, email: string): Promise<void> {
  await sendSignInCode(page, email);

  const verify = await page.request.post("/api/auth/sign-in/email-otp", {
    headers: authHeaders(),
    data: { email, otp: "000000" },
  });
  expect(verify.status(), "sign-in/email-otp status").toBe(200);

  await page.goto("/app");
  await expect(page).toHaveURL(/\/app$/);
}
