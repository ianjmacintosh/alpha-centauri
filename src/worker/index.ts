import { Hono } from "hono";

import { createAuth, currentSession } from "./auth";
import { getMockSender } from "./email/sender";
import type { WorkerEnv } from "./env";
import {
  peekDailySendCap,
  peekOtpSendBudget,
  recordDailySend,
  recordOtpSend,
  resolveDailyCap,
} from "./otp-send-throttle";
import { isRateLimitExempt } from "./rate-limit-exemption";
import { endSession, listSessions } from "./sessions";
import {
  CURRENT_ENVIRONMENT_HOSTS,
  IS_PRODUCTION_ENVIRONMENT,
  isTrustedRequestOrigin,
  matchesHostPattern,
  PRODUCTION_HOST,
} from "./trusted-origins";
import { verifyTurnstile, type TurnstileVerifier } from "./turnstile";

/**
 * The `action` the `/login` Turnstile widget renders with. Verified on
 * production builds; omitted on test-key environments (`staging`, `local`).
 */
const TURNSTILE_ACTION = "send-otp";

/**
 * Injectable dependencies for `createApp`, allowing Seam 1 Worker tests to
 * stub `verifyTurnstile` and simulate production/staging shapes without
 * separate builds.
 */
export interface AppDeps {
  verifyTurnstile?: TurnstileVerifier;
  turnstileHosts?: readonly string[];
  isProductionEnvironment?: boolean;
}

/**
 * Gateway Worker: owns `/api/*` and forwards everything else to `env.ASSETS`
 * so the static SPA and its `single-page-application` fallback stay intact.
 */
export function createApp(deps: AppDeps = {}) {
  const verifyTurnstileToken = deps.verifyTurnstile ?? verifyTurnstile;
  const turnstileHosts = deps.turnstileHosts ?? CURRENT_ENVIRONMENT_HOSTS;
  const turnstileStrict =
    deps.isProductionEnvironment ?? IS_PRODUCTION_ENVIRONMENT;
  const app = new Hono<{ Bindings: WorkerEnv }>();

  /**
   * CSRF origin check on every state-changing `/api/*` request outside
   * `/api/auth/*` (Better Auth checks origins on its own routes). External
   * webhooks (which send no `Origin`) should be mounted outside `/api/*` and
   * verify request signatures instead.
   */
  app.use("/api/*", async (c, next) => {
    if (
      c.req.method !== "GET" &&
      c.req.method !== "HEAD" &&
      !c.req.path.startsWith("/api/auth/") &&
      !isTrustedRequestOrigin(
        c.req.header("origin") ?? null,
        c.req.header("host") ?? new URL(c.req.url).host,
      )
    ) {
      return c.json({ error: "Invalid origin" }, 403);
    }
    await next();
  });

  /**
   * Send-OTP choke point (registered ahead of `/api/auth/*`):
   *   1. Fail-closed Turnstile verification (`x-turnstile-token` header).
   *   2. Fail-closed on the production host if `RESEND_API_KEY` is missing.
   *   3. Global UTC daily outbound email cap.
   *   4. Reject non-`sign-in` OTP types (prevents email enumeration).
   *   5. Per-email fixed-window throttle (exempted for local e2e IP).
   *   6. Delegate to Better Auth (which enforces its own per-IP limiter).
   *   7. Increment counters only when Better Auth returns 200.
   */
  app.post("/api/auth/email-otp/send-verification-otp", async (c) => {
    const secret = c.env.TURNSTILE_SECRET_KEY;
    if (!secret) {
      return c.json(
        { error: "Bot check is unavailable. Try again later." },
        503,
      );
    }

    const ok = await verifyTurnstileToken({
      secret,
      token: c.req.header("x-turnstile-token") ?? null,
      remoteIp: c.req.header("cf-connecting-ip") ?? null,
      expectedAction: turnstileStrict ? TURNSTILE_ACTION : undefined,
      allowedHostnames: turnstileStrict ? turnstileHosts : [],
    });
    if (!ok) {
      return c.json(
        { error: "Bot check failed. Reload the page and try again." },
        403,
      );
    }

    if (
      matchesHostPattern(
        c.req.header("host") ?? new URL(c.req.url).host,
        PRODUCTION_HOST,
      ) &&
      !c.env.RESEND_API_KEY
    ) {
      return c.json(
        { error: "Sign-in email is temporarily unavailable. Try again later." },
        503,
      );
    }

    const tooManyRequests = (retryAfter: number) =>
      c.json({ error: "Too many requests. Please try again later." }, 429, {
        "Retry-After": String(retryAfter),
      });

    const daily = await peekDailySendCap(
      c.env.DB,
      resolveDailyCap(c.env.SEND_OTP_DAILY_CAP, c.env.RESEND_API_KEY),
    );
    if (!daily.allowed) return tooManyRequests(daily.retryAfter);

    let email = "";
    let type: unknown;
    try {
      const body = (await c.req.raw.clone().json()) as {
        email?: unknown;
        type?: unknown;
      };
      if (typeof body.email === "string") {
        email = body.email.trim().toLowerCase();
      }
      type = body.type;
    } catch {
      // Malformed JSON falls through to Better Auth (400).
    }

    if (email && type !== "sign-in") {
      return c.json({ error: "Only sign-in codes can be sent." }, 400);
    }

    if (email && !isRateLimitExempt(c.req.raw.headers)) {
      const budget = await peekOtpSendBudget(c.env.DB, email);
      if (!budget.allowed) return tooManyRequests(budget.retryAfter);
    }

    const res = await createAuth(c.env, c.req.raw).handler(c.req.raw);

    if (res.status === 200) {
      await recordDailySend(c.env.DB);
      if (email) await recordOtpSend(c.env.DB, email);
    }

    return res;
  });

  /**
   * Account-deletion request path: metered against the same global daily
   * outbound email cap as send-OTP before delegating to Better Auth.
   */
  app.post("/api/auth/delete-user", async (c) => {
    const daily = await peekDailySendCap(
      c.env.DB,
      resolveDailyCap(c.env.SEND_OTP_DAILY_CAP, c.env.RESEND_API_KEY),
    );
    if (!daily.allowed) {
      return c.json(
        { error: "Too many requests. Please try again later." },
        429,
        { "Retry-After": String(daily.retryAfter) },
      );
    }

    const res = await createAuth(c.env, c.req.raw).handler(c.req.raw);

    if (res.status === 200) {
      await recordDailySend(c.env.DB);
    }

    return res;
  });

  app.all("/api/auth/*", (c) => {
    const auth = createAuth(c.env, c.req.raw);
    return auth.handler(c.req.raw);
  });

  /** Server-side session check for authenticated routes. */
  app.get("/api/me", async (c) => {
    const session = await currentSession(c);
    if (!session) {
      return c.json({ error: "Not signed in" }, 401);
    }

    return c.json({
      email: session.user.email,
    });
  });

  /** Active browser sessions for the signed-in user. */
  app.get("/api/sessions", async (c) => {
    const session = await currentSession(c);
    if (!session) return c.json({ error: "Not signed in" }, 401);
    return c.json({
      sessions: await listSessions(
        c.env.DB,
        session.user.id,
        session.session.id,
      ),
    });
  });

  app.delete("/api/sessions/:sessionId", async (c) => {
    const session = await currentSession(c);
    if (!session) return c.json({ error: "Not signed in" }, 401);
    const sessionId = c.req.param("sessionId");
    if (sessionId === session.session.id) {
      return c.json({ error: "Log out to end this session" }, 400);
    }
    const found = await endSession(c.env.DB, session.user.id, sessionId);
    return found ? c.body(null, 204) : c.json({ error: "Not found" }, 404);
  });

  /**
   * DEV + mock-only helper returning the last account-deletion confirmation
   * URL recorded by `MockEmailSender` so local Playwright tests can complete
   * account deletion without a real inbox. Stripped from production/staging
   * bundles because `import.meta.env.DEV` is statically `false` under build.
   */
  if (import.meta.env.DEV) {
    app.get("/api/test/last-delete-link", (c) => {
      if (c.env.RESEND_API_KEY) {
        return c.json({ error: "Not found" }, 404);
      }

      const email = c.req.query("email");
      if (!email) {
        return c.json({ error: "email query param is required" }, 400);
      }

      const last = getMockSender()
        .deleteLinksSent.filter((e) => e.to === email)
        .at(-1);
      if (!last) {
        return c.json(
          { error: "no delete link has been sent to that address" },
          404,
        );
      }

      return c.json({ url: last.url });
    });
  }

  // Any other `/api/*` path is unhandled.
  app.all("/api/*", (c) => c.json({ error: "Not found" }, 404));

  // Everything else falls through to static SPA assets.
  app.all("*", (c) => c.env.ASSETS.fetch(c.req.raw));

  return app;
}

export default createApp();
