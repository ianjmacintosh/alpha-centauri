/**
 * Bindings and vars available to the Worker at runtime.
 *
 * On Cloudflare Workers these only exist per request, which is why
 * `createAuth` is a per-request factory rather than a module-level singleton.
 */
export interface WorkerEnv {
  /** D1 database for this environment (see wrangler.jsonc `d1_databases`). */
  DB: D1Database;
  /** Signing secret for Better Auth. A Cloudflare secret, never committed. */
  BETTER_AUTH_SECRET: string;
  /**
   * Cloudflare Turnstile secret key, used server-side to verify the widget
   * token on the send-OTP path (see `src/worker/turnstile.ts`). Fails closed
   * (503) when unset.
   */
  TURNSTILE_SECRET_KEY: string;
  /**
   * Enables `buildTestLoginOTP`'s fixed test-login code (`000000`) for
   * `+e2e-test@` addresses. Set to `"true"` in `wrangler.jsonc`'s `local`,
   * `dev`, and `staging` envs; absent (falsy) in `production`.
   */
  TEST_LOGIN_ENABLED?: string;
  /**
   * Max outbound emails the app will send app-wide in one UTC day — guards
   * the shared Resend quota across send-OTP and account-deletion emails.
   * A positive integer always wins; unset / non-numeric / <= 0 falls back to
   * `DEFAULT_DAILY_CAP` (90) when `RESEND_API_KEY` is present and to uncapped
   * (`Infinity`) when absent.
   */
  SEND_OTP_DAILY_CAP?: string;
  /**
   * Resend API key. Its presence decides the email sender: present =>
   * `ResendEmailSender`, absent => `MockEmailSender`. A Cloudflare secret.
   */
  RESEND_API_KEY?: string;
  /** The static SPA assets (`wrangler.jsonc` `assets.binding`). */
  ASSETS: Fetcher;
}
