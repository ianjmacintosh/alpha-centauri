/**
 * Client IP Playwright presents (as `cf-connecting-ip`) on rate-limited auth
 * requests so local e2e runs don't collide into 429s.
 *
 * Uses an RFC 3849 IPv6 documentation address (`2001:db8::/32`): valid
 * everywhere an IP is parsed downstream, never assigned to a real client.
 */
export const E2E_RATE_LIMIT_EXEMPT_IP = "2001:db8::e2e";
