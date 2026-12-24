import { hostnameInList } from "./trusted-origins";

/**
 * Cloudflare Turnstile server-side verification for the send-OTP path.
 *
 * Fail closed, never open: a missing/oversized token, non-2xx `siteverify`
 * response, malformed body, timeout, thrown fetch, mismatched `action`, or
 * unrecognised `hostname` all resolve to `false`.
 */

const SITEVERIFY_URL =
  "https://challenges.cloudflare.com/turnstile/v0/siteverify";

const MAX_TOKEN_LENGTH = 2048;

const SITEVERIFY_TIMEOUT_MS = 10_000;

interface SiteverifyResult {
  success?: boolean;
  action?: string;
  hostname?: string;
}

export interface VerifyTurnstileOptions {
  /** Per-environment Turnstile secret key (`TURNSTILE_SECRET_KEY`). */
  secret: string;
  /** Token produced by the client widget, or `null` if absent. */
  token: string | null;
  /** Caller IP (`cf-connecting-ip`), forwarded to `siteverify` when present. */
  remoteIp: string | null;
  /**
   * Expected widget `action` (checked in production; omitted on test-key
   * environments where `siteverify` doesn't echo a stable action).
   */
  expectedAction?: string;
  /**
   * Allowed hostnames the challenge may have been solved on (checked in
   * production against `CURRENT_ENVIRONMENT_HOSTS`; empty on test-key envs).
   */
  allowedHostnames?: readonly string[];
}

export type TurnstileVerifier = (
  options: VerifyTurnstileOptions,
) => Promise<boolean>;

export const verifyTurnstile: TurnstileVerifier = async ({
  secret,
  token,
  remoteIp,
  expectedAction,
  allowedHostnames,
}) => {
  if (!token || token.length > MAX_TOKEN_LENGTH) return false;

  const body = new URLSearchParams({ secret, response: token });
  if (remoteIp) body.set("remoteip", remoteIp);

  let result: SiteverifyResult;
  try {
    const res = await fetch(SITEVERIFY_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body,
      signal: AbortSignal.timeout(SITEVERIFY_TIMEOUT_MS),
    });
    if (!res.ok) return false;
    result = (await res.json()) as SiteverifyResult;
  } catch {
    return false;
  }

  if (result.success !== true) return false;
  if (expectedAction !== undefined && result.action !== expectedAction) {
    return false;
  }
  if (
    allowedHostnames &&
    allowedHostnames.length > 0 &&
    !hostnameInList(result.hostname ?? "", allowedHostnames)
  ) {
    return false;
  }
  return true;
};
