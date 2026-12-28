import { env } from "cloudflare:workers";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { TEST_EMAILS } from "../../test/emails";
import { network } from "../../test/msw-network";
import { pruneExpiredAuthRows } from "./cleanup";
import { getMockSender } from "./email/sender";
import { createApp } from "./index";
import { E2E_RATE_LIMIT_EXEMPT_IP } from "./rate-limit-exemption";
import { PRODUCTION_HOST } from "./trusted-origins";

const BASE = "https://app.test";
const passTurnstile = async () => true;
const failTurnstile = async () => false;

function cookieHeader(res: Response): string {
  return res.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");
}

async function signInAs(
  app: ReturnType<typeof createApp>,
  email: string,
  userAgent = "Mozilla/5.0 (Macintosh; Intel Mac OS X) Chrome/120.0",
) {
  const sendRes = await app.fetch(
    new Request(`${BASE}/api/auth/email-otp/send-verification-otp`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: BASE,
        "x-turnstile-token": "ok",
        "cf-connecting-ip": E2E_RATE_LIMIT_EXEMPT_IP,
      },
      body: JSON.stringify({ email, type: "sign-in" }),
    }),
    env,
  );
  expect(sendRes.status).toBe(200);

  const sent = getMockSender()
    .sent.filter((m) => m.to === email)
    .at(-1);
  expect(sent).toBeDefined();

  const verifyRes = await app.fetch(
    new Request(`${BASE}/api/auth/sign-in/email-otp`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: BASE,
        "user-agent": userAgent,
      },
      body: JSON.stringify({ email, otp: sent!.otp }),
    }),
    env,
  );
  expect(verifyRes.status).toBe(200);
  return cookieHeader(verifyRes);
}

describe("Worker gateway, auth, Turnstile, email, and sessions", () => {
  beforeEach(() => {
    getMockSender().clear();
  });

  it("forwards non-API routes to ASSETS, adds security headers, and returns 404 for unknown /api/* paths", async () => {
    const app = createApp({ verifyTurnstile: passTurnstile });

    const spa = await app.fetch(new Request(`${BASE}/some/client/route`), env);
    expect(spa.status).toBe(200);
    expect(await spa.text()).toContain("text-alpha-centauri");

    const api = await app.fetch(new Request(`${BASE}/api/does-not-exist`), env);
    expect(api.status).toBe(404);
    expect(api.headers.get("x-content-type-options")).toBe("nosniff");
    expect(api.headers.get("x-frame-options")).toBe("DENY");
    expect(api.headers.get("referrer-policy")).toBe(
      "strict-origin-when-cross-origin",
    );
  });

  it("rejects mutating /api/* requests with a missing or untrusted Origin", async () => {
    const app = createApp({ verifyTurnstile: passTurnstile });

    const noOrigin = await app.fetch(
      new Request(`${BASE}/api/sessions/abc`, { method: "DELETE" }),
      env,
    );
    expect(noOrigin.status).toBe(403);

    const badOrigin = await app.fetch(
      new Request(`${BASE}/api/sessions/abc`, {
        method: "DELETE",
        headers: { origin: "https://evil.example" },
      }),
      env,
    );
    expect(badOrigin.status).toBe(403);

    const httpDowngrade = await app.fetch(
      new Request(`${BASE}/api/sessions/abc`, {
        method: "DELETE",
        headers: { origin: "http://app.test" },
      }),
      env,
    );
    expect(httpDowngrade.status).toBe(403);
  });

  it("enforces Turnstile fail-closed, Better Auth error payloads, and blocks mock email on production for both OTP and account deletion", async () => {
    const appPass = createApp({ verifyTurnstile: passTurnstile });
    const appFail = createApp({ verifyTurnstile: failTurnstile });
    const appProd = createApp({
      verifyTurnstile: passTurnstile,
      isProductionEnvironment: true,
    });

    const noSecret = await appPass.fetch(
      new Request(`${BASE}/api/auth/email-otp/send-verification-otp`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: BASE },
        body: JSON.stringify({
          email: TEST_EMAILS.workerSignIn,
          type: "sign-in",
        }),
      }),
      { ...env, TURNSTILE_SECRET_KEY: "" },
    );
    expect(noSecret.status).toBe(503);
    expect(await noSecret.json()).toMatchObject({
      code: "TURNSTILE_UNAVAILABLE",
      message: expect.stringContaining("Bot check is unavailable"),
    });

    const badToken = await appFail.fetch(
      new Request(`${BASE}/api/auth/email-otp/send-verification-otp`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: BASE },
        body: JSON.stringify({
          email: TEST_EMAILS.workerSignIn,
          type: "sign-in",
        }),
      }),
      env,
    );
    expect(badToken.status).toBe(403);
    expect(await badToken.json()).toMatchObject({
      code: "TURNSTILE_FAILED",
      message: expect.stringContaining("Bot check failed"),
    });

    const prodNoResend = await appPass.fetch(
      new Request(
        `https://${PRODUCTION_HOST}/api/auth/email-otp/send-verification-otp`,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            origin: `https://${PRODUCTION_HOST}`,
            "x-turnstile-token": "ok",
          },
          body: JSON.stringify({
            email: TEST_EMAILS.workerSignIn,
            type: "sign-in",
          }),
        },
      ),
      { ...env, RESEND_API_KEY: undefined },
    );
    expect(prodNoResend.status).toBe(503);

    const prodDeleteNoResend = await appProd.fetch(
      new Request(`${BASE}/api/auth/delete-user`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: BASE },
        body: JSON.stringify({ callbackURL: "/" }),
      }),
      { ...env, RESEND_API_KEY: undefined },
    );
    expect(prodDeleteNoResend.status).toBe(503);
    expect(await prodDeleteNoResend.json()).toMatchObject({
      code: "EMAIL_UNAVAILABLE",
      message: expect.stringContaining("temporarily unavailable"),
    });
  });

  it("sends via Resend when RESEND_API_KEY is set", async () => {
    const sentPayloads: Array<{ to: string; subject: string }> = [];
    network.use(
      http.post("https://api.resend.com/emails", async ({ request }) => {
        const body = (await request.json()) as { to: string; subject: string };
        sentPayloads.push(body);
        return HttpResponse.json({ id: "email_123" });
      }),
    );

    const app = createApp({ verifyTurnstile: passTurnstile });
    const res = await app.fetch(
      new Request(`${BASE}/api/auth/email-otp/send-verification-otp`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: BASE,
          "x-turnstile-token": "ok",
          "cf-connecting-ip": E2E_RATE_LIMIT_EXEMPT_IP,
        },
        body: JSON.stringify({
          email: TEST_EMAILS.workerResendMsw,
          type: "sign-in",
        }),
      }),
      { ...env, RESEND_API_KEY: "re_test_key" },
    );
    expect(res.status).toBe(200);
    expect(sentPayloads).toHaveLength(1);
    expect(sentPayloads[0].to).toBe(TEST_EMAILS.workerResendMsw);
  });

  it("completes OTP sign-in, immediate remote session revocation, and immediate account deletion", async () => {
    const app = createApp({ verifyTurnstile: passTurnstile });

    // Signed out => /api/me is 401.
    const unauth = await app.fetch(new Request(`${BASE}/api/me`), env);
    expect(unauth.status).toBe(401);

    // Sign in from two browsers to exercise /api/sessions listing & revocation.
    const cookieA = await signInAs(
      app,
      TEST_EMAILS.workerSessions,
      "Mozilla/5.0 (Macintosh; Intel Mac OS X) Chrome/120.0",
    );
    const cookieB = await signInAs(
      app,
      TEST_EMAILS.workerSessions,
      "Mozilla/5.0 (Windows NT 10.0) Firefox/121.0",
    );

    const meRes = await app.fetch(
      new Request(`${BASE}/api/me`, { headers: { cookie: cookieB } }),
      env,
    );
    expect(meRes.status).toBe(200);
    expect(await meRes.json()).toEqual({ email: TEST_EMAILS.workerSessions });

    const sessionsRes = await app.fetch(
      new Request(`${BASE}/api/sessions`, { headers: { cookie: cookieB } }),
      env,
    );
    expect(sessionsRes.status).toBe(200);
    const { sessions } = (await sessionsRes.json()) as {
      sessions: Array<{ id: string; device: string; current: boolean }>;
    };
    expect(sessions).toHaveLength(2);
    const current = sessions.find((s) => s.current)!;
    const other = sessions.find((s) => !s.current)!;

    // Cannot revoke current session via DELETE /api/sessions/:id.
    const selfRevoke = await app.fetch(
      new Request(`${BASE}/api/sessions/${current.id}`, {
        method: "DELETE",
        headers: { cookie: cookieB, origin: BASE },
      }),
      env,
    );
    expect(selfRevoke.status).toBe(400);

    // Can revoke the other browser's session and it is rejected IMMEDIATELY.
    const revokeOther = await app.fetch(
      new Request(`${BASE}/api/sessions/${other.id}`, {
        method: "DELETE",
        headers: { cookie: cookieB, origin: BASE },
      }),
      env,
    );
    expect(revokeOther.status).toBe(204);

    const revokedAccess = await app.fetch(
      new Request(`${BASE}/api/me`, { headers: { cookie: cookieA } }),
      env,
    );
    expect(revokedAccess.status).toBe(401);

    // Account deletion sends an email link and immediately invalidates all sessions.
    const delCookie = await signInAs(app, TEST_EMAILS.workerDelete);
    const delReq = await app.fetch(
      new Request(`${BASE}/api/auth/delete-user`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: delCookie,
          origin: BASE,
          "cf-connecting-ip": E2E_RATE_LIMIT_EXEMPT_IP,
        },
        body: JSON.stringify({ callbackURL: "/" }),
      }),
      env,
    );
    expect(delReq.status).toBe(200);

    const linkRes = await app.fetch(
      new Request(
        `${BASE}/api/test/last-delete-link?email=${encodeURIComponent(TEST_EMAILS.workerDelete)}`,
      ),
      env,
    );
    expect(linkRes.status).toBe(200);
    const { url } = (await linkRes.json()) as { url: string };

    const cbRes = await app.fetch(
      new Request(url, { headers: { cookie: delCookie }, redirect: "manual" }),
      env,
    );
    expect(cbRes.status).toBe(302);
    expect(
      cbRes.headers.getSetCookie().some((c) => c.includes("Max-Age=0")),
    ).toBe(true);

    // Passing the original unmodified cookie still returns 401 immediately.
    const afterDelete = await app.fetch(
      new Request(`${BASE}/api/me`, { headers: { cookie: delCookie } }),
      env,
    );
    expect(afterDelete.status).toBe(401);
  });

  it("supports the +e2e-test@ fixed 000000 code only when TEST_LOGIN_ENABLED=true", async () => {
    const app = createApp({ verifyTurnstile: passTurnstile });

    const sendRes = await app.fetch(
      new Request(`${BASE}/api/auth/email-otp/send-verification-otp`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: BASE,
          "x-turnstile-token": "ok",
          "cf-connecting-ip": E2E_RATE_LIMIT_EXEMPT_IP,
        },
        body: JSON.stringify({
          email: TEST_EMAILS.workerFixedCode,
          type: "sign-in",
        }),
      }),
      env,
    );
    expect(sendRes.status).toBe(200);

    const verifyRes = await app.fetch(
      new Request(`${BASE}/api/auth/sign-in/email-otp`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: BASE },
        body: JSON.stringify({
          email: TEST_EMAILS.workerFixedCode,
          otp: "000000",
        }),
      }),
      env,
    );
    expect(verifyRes.status).toBe(200);
  });

  it("blocks email-probing endpoints and returns identical responses for known and unknown emails", async () => {
    const app = createApp({ verifyTurnstile: passTurnstile });

    const resetRes = await app.fetch(
      new Request(`${BASE}/api/auth/email-otp/request-password-reset`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: BASE },
        body: JSON.stringify({ email: TEST_EMAILS.workerProbeUnknown }),
      }),
      env,
    );
    expect(resetRes.status).toBe(404);

    const wrongType = await app.fetch(
      new Request(`${BASE}/api/auth/email-otp/send-verification-otp`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: BASE,
          "x-turnstile-token": "ok",
          "cf-connecting-ip": E2E_RATE_LIMIT_EXEMPT_IP,
        },
        body: JSON.stringify({
          email: TEST_EMAILS.workerProbeUnknown,
          type: "forget-password",
        }),
      }),
      env,
    );
    expect(wrongType.status).toBe(400);

    await signInAs(app, TEST_EMAILS.workerProbeKnown);

    const wrongCodeKnown = await app.fetch(
      new Request(`${BASE}/api/auth/sign-in/email-otp`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: BASE },
        body: JSON.stringify({
          email: TEST_EMAILS.workerProbeKnown,
          otp: "999999",
        }),
      }),
      env,
    );
    const wrongCodeUnknown = await app.fetch(
      new Request(`${BASE}/api/auth/sign-in/email-otp`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: BASE },
        body: JSON.stringify({
          email: TEST_EMAILS.workerProbeUnknown,
          otp: "999999",
        }),
      }),
      env,
    );
    expect(wrongCodeKnown.status).toBe(wrongCodeUnknown.status);
    expect(await wrongCodeKnown.text()).toBe(await wrongCodeUnknown.text());
  });

  it("logs stack frames but not the message for unhandled errors", async () => {
    const app = createApp({ verifyTurnstile: passTurnstile });
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const res = await app.fetch(new Request(`${BASE}/api/me`), {
        ...env,
        BETTER_AUTH_SECRET: "",
      });
      expect(res.status).toBe(500);
      const logged = String(spy.mock.calls[0][0]);
      const entry = JSON.parse(logged) as { stack: string[] };
      expect(entry.stack[0]).toContain("createAuth");
      expect(logged).not.toContain("is not set");
    } finally {
      spy.mockRestore();
    }
  });

  it("prunes expired auth and throttle rows via scheduled cleanup while keeping active rows", async () => {
    const now = Date.UTC(2026, 5, 10, 3, 0, 0);
    const pastIso = new Date(now - 60_000).toISOString();
    const futureIso = new Date(now + 60_000).toISOString();

    await env.DB.batch([
      env.DB.prepare('DELETE FROM "verification"'),
      env.DB.prepare('DELETE FROM "otpSendThrottle"'),
      env.DB.prepare('DELETE FROM "otpSendDaily"'),
      env.DB.prepare(
        'INSERT INTO "verification" ("id", "identifier", "value", "expiresAt", "createdAt", "updatedAt") VALUES (?1, ?2, ?3, ?4, ?4, ?4)',
      ).bind("v-expired", "a", "1", pastIso),
      env.DB.prepare(
        'INSERT INTO "verification" ("id", "identifier", "value", "expiresAt", "createdAt", "updatedAt") VALUES (?1, ?2, ?3, ?4, ?4, ?4)',
      ).bind("v-active", "b", "2", futureIso),
      env.DB.prepare(
        'INSERT INTO "otpSendThrottle" ("email", "count", "windowStart") VALUES (?1, 3, ?2)',
      ).bind(TEST_EMAILS.workerSignIn, now - 20 * 60_000),
      env.DB.prepare(
        'INSERT INTO "otpSendThrottle" ("email", "count", "windowStart") VALUES (?1, 1, ?2)',
      ).bind(TEST_EMAILS.workerNoMarker, now - 60_000),
      env.DB.prepare(
        'INSERT INTO "otpSendDaily" ("day", "count") VALUES (?1, 5)',
      ).bind("2026-06-01"),
      env.DB.prepare(
        'INSERT INTO "otpSendDaily" ("day", "count") VALUES (?1, 2)',
      ).bind("2026-06-10"),
    ]);

    await pruneExpiredAuthRows(env.DB, now);

    const verifications = await env.DB.prepare(
      'SELECT "id" FROM "verification" ORDER BY "id"',
    ).all<{ id: string }>();
    expect(verifications.results.map((r) => r.id)).toEqual(["v-active"]);

    const throttles = await env.DB.prepare(
      'SELECT "email" FROM "otpSendThrottle"',
    ).all<{ email: string }>();
    expect(throttles.results.map((r) => r.email)).toEqual([
      TEST_EMAILS.workerNoMarker,
    ]);

    const daily = await env.DB.prepare('SELECT "day" FROM "otpSendDaily"').all<{
      day: string;
    }>();
    expect(daily.results.map((r) => r.day)).toEqual(["2026-06-10"]);
  });
});
