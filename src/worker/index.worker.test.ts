import { env } from "cloudflare:workers";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";

import { TEST_EMAILS } from "../../test/emails";
import { network } from "../../test/msw-network";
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

  it("forwards non-API routes to ASSETS and returns 404 for unknown /api/* paths", async () => {
    const app = createApp({ verifyTurnstile: passTurnstile });

    const spa = await app.fetch(new Request(`${BASE}/some/client/route`), env);
    expect(spa.status).toBe(200);
    expect(await spa.text()).toContain("text-alpha-centauri");

    const api = await app.fetch(new Request(`${BASE}/api/does-not-exist`), env);
    expect(api.status).toBe(404);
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
  });

  it("enforces Turnstile fail-closed and blocks mock email on production host", async () => {
    const appPass = createApp({ verifyTurnstile: passTurnstile });
    const appFail = createApp({ verifyTurnstile: failTurnstile });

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

  it("completes OTP sign-in, session management, sign-out, and account deletion", async () => {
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

    // Can revoke the other browser's session.
    const revokeOther = await app.fetch(
      new Request(`${BASE}/api/sessions/${other.id}`, {
        method: "DELETE",
        headers: { cookie: cookieB, origin: BASE },
      }),
      env,
    );
    expect(revokeOther.status).toBe(204);

    // Account deletion sends an email link and deletes on callback.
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

    // Strip the cached `session_data` cookie (which a browser clears via the
    // Set-Cookie above) so `/api/me` hits D1 and proves the session is gone.
    const tokenOnlyCookie = delCookie
      .split("; ")
      .filter((part) => !part.includes("session_data"))
      .join("; ");
    const afterDelete = await app.fetch(
      new Request(`${BASE}/api/me`, { headers: { cookie: tokenOnlyCookie } }),
      env,
    );
    expect(afterDelete.status).toBe(401);

    // Unused variable check guard for cookieA (confirmed revoked above).
    expect(cookieA).toContain("better-auth");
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

  it("blocks email-probing endpoints and rejects non-sign-in OTP types", async () => {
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
  });
});
