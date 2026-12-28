import { Hono } from "hono";

import { createAuth, currentSession } from "./auth";
import { pruneExpiredAuthRows } from "./cleanup";
import { getMockSender } from "./email/sender";
import type { WorkerEnv } from "./env";
import {
  refundDailySendCap,
  refundOtpSendBudget,
  reserveDailySendCap,
  reserveOtpSendBudget,
  resolveDailyCap,
} from "./otp-send-throttle";
import { isRateLimitExempt } from "./rate-limit-exemption";
import { endSession, listSessions } from "./sessions";
import {
  CURRENT_ENVIRONMENT_HOSTS,
  hostnameInList,
  IS_PRODUCTION_ENVIRONMENT,
  isTrustedRequestOrigin,
  PRODUCTION_HOSTS,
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

  const isProductionEmailUnavailable = (
    host: string,
    env: WorkerEnv,
  ): boolean =>
    (turnstileStrict || hostnameInList(host, PRODUCTION_HOSTS)) &&
    !env.RESEND_API_KEY;

  /**
   * Structured JSON error handler so API clients never receive plain-text 500s.
   * Logs stack frames but not `err.message`, which could carry a credential.
   */
  app.onError((err, c) => {
    console.error(
      JSON.stringify({
        level: "error",
        event: "unhandled_worker_error",
        method: c.req.method,
        path: c.req.path,
        errorName: err.name,
        stack: err.stack?.split("\n").filter((line) => /^\s+at /.test(line)),
      }),
    );
    return c.json({ error: "Internal server error" }, 500);
  });

  /** Baseline security headers on all Worker-served responses. */
  app.use("*", async (c, next) => {
    await next();
    c.header("X-Content-Type-Options", "nosniff");
    c.header("X-Frame-Options", "DENY");
    c.header("Referrer-Policy", "strict-origin-when-cross-origin");
    c.header("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  });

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
   *   2. Fail-closed on production if `RESEND_API_KEY` is missing.
   *   3. Reject non-`sign-in` OTP types (prevents email enumeration).
   *   4. Atomically reserve global UTC daily cap and per-email budget BEFORE
   *      invoking Better Auth / Resend (eliminating TOCTOU bursts).
   *   5. Delegate to Better Auth (which enforces its own per-IP limiter).
   *   6. Refund reserved budget if Better Auth returns non-200 or throws.
   *
   * Returns Better Auth's `{ code, message }` shape so `authClient` surfaces
   * the user-facing message cleanly.
   */
  app.post("/api/auth/email-otp/send-verification-otp", async (c) => {
    const secret = c.env.TURNSTILE_SECRET_KEY;
    if (!secret) {
      return c.json(
        {
          code: "TURNSTILE_UNAVAILABLE",
          message: "Bot check is unavailable. Try again later.",
        },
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
        {
          code: "TURNSTILE_FAILED",
          message: "Bot check failed. Reload the page and try again.",
        },
        403,
      );
    }

    const requestHost = c.req.header("host") ?? new URL(c.req.url).host;
    if (isProductionEmailUnavailable(requestHost, c.env)) {
      return c.json(
        {
          code: "EMAIL_UNAVAILABLE",
          message: "Sign-in email is temporarily unavailable. Try again later.",
        },
        503,
      );
    }

    let email = "";
    let type: unknown;
    try {
      const body = (await c.req.raw.clone().json()) as {
        email?: unknown;
        type?: unknown;
      };
      if (body && typeof body === "object") {
        if (typeof body.email === "string") {
          email = body.email.trim().toLowerCase();
        }
        type = body.type;
      }
    } catch {
      // Malformed JSON falls through to Better Auth (400).
    }

    if (email && type !== "sign-in") {
      return c.json(
        {
          code: "INVALID_OTP_TYPE",
          message: "Only sign-in codes can be sent.",
        },
        400,
      );
    }

    const tooManyRequests = (retryAfter: number) =>
      c.json(
        {
          code: "RATE_LIMITED",
          message: "Too many requests. Please try again later.",
        },
        429,
        { "Retry-After": String(retryAfter) },
      );

    const now = Date.now();
    const dailyCap = resolveDailyCap(
      c.env.SEND_OTP_DAILY_CAP,
      c.env.RESEND_API_KEY,
    );
    const dailyReserved = Number.isFinite(dailyCap);
    const daily = await reserveDailySendCap(c.env.DB, dailyCap, now);
    if (!daily.allowed) return tooManyRequests(daily.retryAfter);

    const shouldReservePerEmail =
      Boolean(email) && !isRateLimitExempt(c.req.raw.headers);
    if (shouldReservePerEmail) {
      const budget = await reserveOtpSendBudget(c.env.DB, email, now);
      if (!budget.allowed) {
        if (dailyReserved) {
          await refundDailySendCap(c.env.DB, now).catch(() => {});
        }
        return tooManyRequests(budget.retryAfter);
      }
    }

    const refundReservations = async () => {
      if (dailyReserved) {
        await refundDailySendCap(c.env.DB, now).catch(() => {});
      }
      if (shouldReservePerEmail) {
        await refundOtpSendBudget(c.env.DB, email, now).catch(() => {});
      }
    };

    let res: Response;
    try {
      res = await createAuth(c.env, c.req.raw).handler(c.req.raw);
    } catch (err) {
      await refundReservations();
      throw err;
    }

    if (res.status !== 200) {
      await refundReservations();
    }

    return res;
  });

  /**
   * Account-deletion request path: enforces the same fail-closed production
   * email guard and atomic global daily cap as send-OTP before delegating to
   * Better Auth. The session check comes first so signed-out requests can never
   * hold daily-cap slots and lock everyone else out of sign-in.
   */
  app.post("/api/auth/delete-user", async (c) => {
    const requestHost = c.req.header("host") ?? new URL(c.req.url).host;
    if (isProductionEmailUnavailable(requestHost, c.env)) {
      return c.json(
        {
          code: "EMAIL_UNAVAILABLE",
          message:
            "Account deletion email is temporarily unavailable. Try again later.",
        },
        503,
      );
    }

    const auth = createAuth(c.env, c.req.raw);
    // Better Auth's own handler below refreshes the session and its cookie.
    const session = await auth.api.getSession({
      headers: c.req.raw.headers,
      query: { disableRefresh: true },
    });
    if (!session) {
      return c.json({ code: "UNAUTHORIZED", message: "Not signed in" }, 401);
    }

    const now = Date.now();
    const dailyCap = resolveDailyCap(
      c.env.SEND_OTP_DAILY_CAP,
      c.env.RESEND_API_KEY,
    );
    const dailyReserved = Number.isFinite(dailyCap);
    const daily = await reserveDailySendCap(c.env.DB, dailyCap, now);
    if (!daily.allowed) {
      return c.json(
        {
          code: "RATE_LIMITED",
          message: "Too many requests. Please try again later.",
        },
        429,
        { "Retry-After": String(daily.retryAfter) },
      );
    }

    let res: Response;
    try {
      res = await auth.handler(c.req.raw);
    } catch (err) {
      if (dailyReserved) {
        await refundDailySendCap(c.env.DB, now).catch(() => {});
      }
      throw err;
    }

    if (res.status !== 200 && dailyReserved) {
      await refundDailySendCap(c.env.DB, now).catch(() => {});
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

const defaultApp = createApp();

export const scheduled: ExportedHandlerScheduledHandler<WorkerEnv> = async (
  _event,
  env,
  ctx,
) => {
  ctx.waitUntil(pruneExpiredAuthRows(env.DB));
};

export default {
  fetch: (request, env, ctx) => defaultApp.fetch(request, env, ctx),
  scheduled,
} satisfies ExportedHandler<WorkerEnv>;
