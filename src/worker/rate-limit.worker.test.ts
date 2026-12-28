import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";

import { TEST_EMAILS } from "../../test/emails";
import { getMockSender } from "./email/sender";
import { createApp } from "./index";
import { E2E_RATE_LIMIT_EXEMPT_IP } from "./rate-limit-exemption";

const BASE = "https://app.test";
const passTurnstile = async () => true;

function sendOtp(
  app: ReturnType<typeof createApp>,
  email: string,
  ip: string,
  envOverrides: Partial<typeof env> = {},
) {
  return app.fetch(
    new Request(`${BASE}/api/auth/email-otp/send-verification-otp`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: BASE,
        "x-turnstile-token": "ok",
        "cf-connecting-ip": ip,
      },
      body: JSON.stringify({ email, type: "sign-in" }),
    }),
    { ...env, ...envOverrides },
  );
}

describe("send-OTP rate limiting", () => {
  beforeEach(async () => {
    getMockSender().clear();
    await env.DB.batch([
      env.DB.prepare('DELETE FROM "rateLimit"'),
      env.DB.prepare('DELETE FROM "otpSendThrottle"'),
      env.DB.prepare('DELETE FROM "otpSendDaily"'),
    ]);
  });

  it("enforces the per-IP limit (3 / 60s)", async () => {
    const app = createApp({ verifyTurnstile: passTurnstile });
    const ip = "203.0.113.10";

    for (let i = 0; i < 3; i++) {
      expect((await sendOtp(app, TEST_EMAILS.workerRateIp, ip)).status).toBe(
        200,
      );
    }
    expect((await sendOtp(app, TEST_EMAILS.workerRateIp, ip)).status).toBe(429);
  });

  it("enforces the per-email limit (5 / 10m) across distinct IPs", async () => {
    const app = createApp({ verifyTurnstile: passTurnstile });

    for (let i = 1; i <= 5; i++) {
      expect(
        (await sendOtp(app, TEST_EMAILS.workerRateEmail, `203.0.113.${20 + i}`))
          .status,
      ).toBe(200);
    }
    const sixth = await sendOtp(
      app,
      TEST_EMAILS.workerRateEmail,
      "203.0.113.99",
    );
    expect(sixth.status).toBe(429);
    expect(Number(sixth.headers.get("retry-after"))).toBeGreaterThan(0);
  });

  it("enforces the global daily cap across distinct emails and IPs", async () => {
    const app = createApp({ verifyTurnstile: passTurnstile });
    const capEnv = { SEND_OTP_DAILY_CAP: "2" };

    expect(
      (await sendOtp(app, TEST_EMAILS.workerRateDailyA, "203.0.113.31", capEnv))
        .status,
    ).toBe(200);
    expect(
      (await sendOtp(app, TEST_EMAILS.workerRateDailyB, "203.0.113.32", capEnv))
        .status,
    ).toBe(200);
    const third = await sendOtp(
      app,
      TEST_EMAILS.workerRateDailyB,
      "203.0.113.33",
      capEnv,
    );
    expect(third.status).toBe(429);
  });

  it("exempts E2E_RATE_LIMIT_EXEMPT_IP from per-IP and per-email limits", async () => {
    const app = createApp({ verifyTurnstile: passTurnstile });

    for (let i = 0; i < 6; i++) {
      const res = await sendOtp(
        app,
        TEST_EMAILS.workerRateExempt,
        E2E_RATE_LIMIT_EXEMPT_IP,
      );
      expect(res.status).toBe(200);
    }
  });

  it("blocks concurrent bursts atomically against the global daily cap (no TOCTOU race)", async () => {
    const app = createApp({ verifyTurnstile: passTurnstile });
    const capEnv = { SEND_OTP_DAILY_CAP: "2" };

    const responses = await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        sendOtp(
          app,
          TEST_EMAILS.workerRateDailyA,
          `203.0.113.${50 + i}`,
          capEnv,
        ),
      ),
    );
    const statuses = responses.map((r) => r.status).sort();
    expect(statuses).toEqual([200, 200, 429, 429, 429, 429]);
  });

  it("never lets signed-out account-deletion bursts hold daily-cap slots", async () => {
    const app = createApp({ verifyTurnstile: passTurnstile });
    const capEnv = { SEND_OTP_DAILY_CAP: "10" };

    const burst = Array.from({ length: 40 }, () =>
      app.fetch(
        new Request(`${BASE}/api/auth/delete-user`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            origin: BASE,
            "cf-connecting-ip": "203.0.113.80",
          },
          body: "{}",
        }),
        { ...env, ...capEnv },
      ),
    );
    const signIn = await sendOtp(
      app,
      TEST_EMAILS.workerRateDailyA,
      "203.0.113.81",
      capEnv,
    );

    expect(signIn.status).toBe(200);
    for (const res of await Promise.all(burst)) expect(res.status).toBe(401);
  });

  it("refunds reserved daily budget when Better Auth rejects a request", async () => {
    const app = createApp({ verifyTurnstile: passTurnstile });
    const capEnv = { SEND_OTP_DAILY_CAP: "1" };

    // Malformed body rejected by Better Auth (400) must not consume the daily slot.
    const badReq = await app.fetch(
      new Request(`${BASE}/api/auth/email-otp/send-verification-otp`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: BASE,
          "x-turnstile-token": "ok",
          "cf-connecting-ip": "203.0.113.70",
        },
        body: "{not-json",
      }),
      { ...env, ...capEnv },
    );
    expect(badReq.status).toBe(400);

    const goodReq = await sendOtp(
      app,
      TEST_EMAILS.workerRateDailyB,
      "203.0.113.71",
      capEnv,
    );
    expect(goodReq.status).toBe(200);
  });
});
