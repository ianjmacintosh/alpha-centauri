import { E2E_RATE_LIMIT_EXEMPT_IP } from "../shared/rate-limit-exemption";

export { E2E_RATE_LIMIT_EXEMPT_IP };

/**
 * Local-dev-only rate-limit exemption check for Playwright E2E traffic.
 * Gated on `import.meta.env.DEV` so Vite strips this exemption completely from
 * deployed staging and production bundles. The global daily cap is never
 * exempted.
 */
export function isRateLimitExempt(headers: Headers): boolean {
  if (!import.meta.env.DEV) return false;
  return headers.get("cf-connecting-ip") === E2E_RATE_LIMIT_EXEMPT_IP;
}
