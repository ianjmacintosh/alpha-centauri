const BASE = "https://app.invalid";

/**
 * Validate a `?redirect=` return path for `/login`. Allows only same-origin
 * paths starting with `/`; rejects scheme-relative URLs (`//host`), backslash
 * tricks (`/\host`), and control characters that browsers strip.
 */
export function parseReturnTo(value: unknown): string | undefined {
  if (typeof value !== "string" || !value.startsWith("/")) {
    return undefined;
  }
  const url = new URL(value, BASE);
  return url.origin === BASE ? url.pathname + url.search + url.hash : undefined;
}
