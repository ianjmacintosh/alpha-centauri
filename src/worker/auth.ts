import { betterAuth } from "better-auth";
import { emailOTP } from "better-auth/plugins";
import { Kysely } from "kysely";
import { D1Dialect } from "kysely-d1";

import { createEmailSender, type EmailSender } from "./email/sender";
import type { WorkerEnv } from "./env";
import { isRateLimitExempt } from "./rate-limit-exemption";
import {
  ALLOWED_HOSTS,
  requestOrigin,
  TRUSTED_ORIGINS,
} from "./trusted-origins";

const MINUTE = 60;
const DAY = 24 * 60 * MINUTE;

/**
 * Optional overrides for `createAuth`, letting tests inject a spy `emailSender`
 * directly without going through `RESEND_API_KEY` or the shared mock.
 */
export interface AuthDeps {
  emailSender?: EmailSender;
}

/**
 * Builds the `generateOTP` callback for Better Auth's `emailOTP` plugin:
 * returns the fixed code `"000000"` for any `+e2e-test@` address when
 * `env.TEST_LOGIN_ENABLED === "true"`, and falls through to Better Auth's
 * random generator otherwise.
 *
 * Always returns a function (never `undefined`), because Better Auth calls
 * `opts.generateOTP(...)` unconditionally. Uses a runtime var rather than
 * `import.meta.env.DEV` so the "off" branch stays testable in plain unit tests.
 */
export function buildTestLoginOTP(
  env: WorkerEnv,
): (data: { email: string }) => string | undefined {
  return ({ email }) => {
    if (env.TEST_LOGIN_ENABLED !== "true") return undefined;
    if (!email.toLowerCase().includes("+e2e-test@")) return undefined;
    return "000000";
  };
}

/**
 * Build a Better Auth instance per request (Cloudflare Worker bindings only
 * arrive on the request context). Wired to D1 via Kysely + `kysely-d1`.
 */
export function createAuth(
  env: WorkerEnv,
  request: Request,
  deps: AuthDeps = {},
) {
  if (!env.BETTER_AUTH_SECRET) {
    throw new Error(
      "BETTER_AUTH_SECRET is not set — copy .dev.vars.example to .dev.vars " +
        "for local dev, or set the Cloudflare secret (see docs/deployment.md).",
    );
  }

  const db = new Kysely({
    dialect: new D1Dialect({ database: env.DB }),
  });

  const emailSender = deps.emailSender ?? createEmailSender(env);
  const origin = requestOrigin(request);

  return betterAuth({
    database: { db, type: "sqlite" },
    secret: env.BETTER_AUTH_SECRET,
    basePath: "/api/auth",
    baseURL: origin ?? { allowedHosts: ALLOWED_HOSTS },
    trustedOrigins: TRUSTED_ORIGINS,
    // Disable unused `emailOTP` paths so password-reset/verification endpoints
    // cannot be probed for registered emails or bypass the send-OTP Turnstile
    // gate and throttles.
    disabledPaths: [
      "/email-otp/request-password-reset",
      "/forget-password/email-otp",
      "/email-otp/reset-password",
      "/email-otp/verify-email",
      "/email-otp/check-verification-otp",
    ],
    session: {
      // Rolling 30-day session, bumped at most once a day of activity.
      expiresIn: 30 * DAY,
      updateAge: 1 * DAY,
      // Keep cookieCache off so remote session revocation and account deletion
      // take effect immediately across all devices instead of waiting for a
      // cached session cookie to expire.
      cookieCache: { enabled: false },
    },
    user: {
      // Account deletion sends an emailed confirmation link instead of deleting
      // immediately.
      deleteUser: {
        enabled: true,
        sendDeleteAccountVerification: async ({ user, url }) => {
          await emailSender.sendDeleteAccountVerification({
            to: user.email,
            url,
          });
        },
      },
    },
    advanced: {
      // Always Secure and host-only (no crossSubDomainCookies): each preview
      // origin gets its own login; browsers still accept Secure on localhost.
      useSecureCookies: true,
      ipAddress: {
        ipAddressHeaders: ["cf-connecting-ip"],
      },
    },
    rateLimit: {
      // Explicit `enabled: true` because Workers does not set NODE_ENV.
      enabled: true,
      storage: "database",
      customRules: {
        "/email-otp/send-verification-otp": (req) =>
          isRateLimitExempt(req.headers) ? false : { window: 60, max: 3 },
        "/delete-user": (req) =>
          isRateLimitExempt(req.headers) ? false : { window: 60, max: 3 },
        // Keep Better Auth's default 3/10s `/sign-in*` rule off the verify
        // endpoint; OTP attempts are already capped at 3 per code.
        "/sign-in/email-otp": false,
      },
    },
    plugins: [
      // Pinned at `better-auth@1.7.30` in package.json so code verification
      // runs before user lookup (preventing email enumeration on verify).
      emailOTP({
        otpLength: 6,
        expiresIn: 60 * MINUTE,
        allowedAttempts: 3,
        disableSignUp: false,
        storeOTP: "hashed",
        generateOTP: buildTestLoginOTP(env),
        async sendVerificationOTP({ email, otp, type }) {
          if (!origin) {
            throw new Error("No allowed origin for the sign-in link");
          }
          await emailSender.sendOtp({ to: email, otp, type, origin });
        },
      }),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;

type SessionContext = {
  env: WorkerEnv;
  req: { raw: Request };
  header: (name: string, value: string, options: { append: boolean }) => void;
};

/**
 * Return the caller's session for this request, or `null` if unauthenticated.
 * Propagates any refreshed session/cache `Set-Cookie` headers onto the route's
 * response.
 */
export async function currentSession(c: SessionContext) {
  const { headers, response } = await createAuth(
    c.env,
    c.req.raw,
  ).api.getSession({
    headers: c.req.raw.headers,
    returnHeaders: true,
  });
  for (const cookie of headers.getSetCookie()) {
    c.header("set-cookie", cookie, { append: true });
  }
  return response;
}
