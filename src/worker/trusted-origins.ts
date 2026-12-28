import { PRODUCTION_DOMAIN } from "../shared/app-config";

/**
 * Every host this Worker recognises, grouped by the environment it belongs to.
 * `TRUSTED_ORIGINS` (Better Auth callback / CSRF) and `ALLOWED_HOSTS` (dynamic
 * `baseURL` resolution) are composed from whichever group matches *this
 * build's own* `CLOUDFLARE_ENV`, so one environment's build never carries
 * another's hosts.
 *
 * Update PRODUCTION_DOMAIN in src/shared/app-config.ts and STAGING_HOSTS below
 * when launching a new project (see docs/deployment.md and /launch-project).
 */

/**
 * Production. The canonical custom domain is the only intended entry point;
 * the production Worker's `workers.dev` subdomain is disabled in wrangler.jsonc.
 */
export const PRODUCTION_HOSTS = [PRODUCTION_DOMAIN] as const;

/**
 * Staging. The long-lived staging host plus the per-commit preview wildcard,
 * scoped to your Cloudflare account's workers.dev subdomain (never bare
 * `*.workers.dev`). All share the staging D1 database.
 */
export const STAGING_HOSTS = [
  "text-alpha-centauri-staging.<account-subdomain>.workers.dev",
  "*-text-alpha-centauri-staging.<account-subdomain>.workers.dev",
] as const;

/** The canonical production host, for exact-match guards (case-insensitive). */
export const PRODUCTION_HOST: string = PRODUCTION_HOSTS[0];

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1"]);

function isLoopbackHost(host: string): boolean {
  return LOOPBACK_HOSTS.has(host.replace(/:\d+$/, "").toLowerCase());
}

/**
 * Whether `hostname` matches `pattern`, case-insensitively (RFC 9110) and
 * wildcard-aware:
 *  - `:*` at the end matches a numeric port (`:\d+`)
 *  - any other `*` matches a single DNS label segment (`[^.:/]+`), never
 *    crossing dots or port colons.
 *
 * Always pass a fixed, trusted string as `pattern`, never untrusted request input.
 */
export function matchesHostPattern(hostname: string, pattern: string): boolean {
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&");
  const regexSource = escaped
    .replace(/:\*$/, ":\\d+")
    .replaceAll("*", "[^.:/]+");
  return new RegExp(`^${regexSource}$`, "i").test(hostname);
}

/** Whether `hostname` matches any pattern in `patterns`. */
export function hostnameInList(
  hostname: string,
  patterns: readonly string[],
): boolean {
  return patterns.some((pattern) => matchesHostPattern(hostname, pattern));
}

/**
 * Whether `originHeader` (a request's `Origin` header) can be trusted for a
 * state-changing, session-cookie-bearing request to this Host. Used by the
 * `/api/*` CSRF middleware in `src/worker/index.ts`.
 *
 * Enforces URL scheme as well as host: non-loopback origins must use `https:`.
 * Trusted iff the origin's scheme is valid and its host either literally equals
 * `requestHost` (case-insensitively) or matches `trustedOrigins` with the same
 * scheme. Missing or malformed `Origin` headers are refused.
 */
export function isTrustedRequestOrigin(
  originHeader: string | null,
  requestHost: string,
  trustedOrigins: readonly string[] = TRUSTED_ORIGINS,
): boolean {
  if (!originHeader) return false;

  let originUrl: URL;
  try {
    originUrl = new URL(originHeader);
  } catch {
    return false;
  }

  const loopback = isLoopbackHost(originUrl.host);
  if (
    originUrl.protocol !== "https:" &&
    !(loopback && originUrl.protocol === "http:")
  ) {
    return false;
  }

  if (originUrl.host.toLowerCase() === requestHost.toLowerCase()) return true;

  return trustedOrigins.some((trusted) => {
    const match = /^(https?):\/\/(.+)$/i.exec(trusted);
    if (!match) return false;
    const [, scheme, hostPattern] = match;
    return (
      originUrl.protocol.toLowerCase() === `${scheme.toLowerCase()}:` &&
      matchesHostPattern(originUrl.host, hostPattern)
    );
  });
}

/**
 * The bare hosts one Workers build should recognize as its own, selected by
 * `CLOUDFLARE_ENV`. `production` and `staging` each get only their own group;
 * `local`, `dev`, or anything unrecognized gets none (falling back to
 * `localhost` in `allowedHostsForEnvironment`).
 */
export function hostsForEnvironment(
  cloudflareEnv: string | null | undefined,
): readonly string[] {
  switch (cloudflareEnv) {
    case "production":
      return PRODUCTION_HOSTS;
    case "staging":
      return STAGING_HOSTS;
    default:
      return [];
  }
}

/**
 * Origins Better Auth honours for sign-in callbacks and CSRF checks for one
 * `CLOUDFLARE_ENV`. Deliberately excludes `localhost`.
 */
export function trustedOriginsForEnvironment(
  cloudflareEnv: string | null | undefined,
): string[] {
  return hostsForEnvironment(cloudflareEnv).map((host) => `https://${host}`);
}

/**
 * Bare host patterns (no protocol) for Better Auth's dynamic `baseURL` config
 * (`baseURL: { allowedHosts: ALLOWED_HOSTS }`). Adds `localhost:*` (and the
 * fictional `app.test` Seam 1 test host when `dev: true`) only for the local
 * shape — never for production or staging builds.
 */
export function allowedHostsForEnvironment(
  cloudflareEnv: string | null | undefined,
  { dev = false }: { dev?: boolean } = {},
): string[] {
  const ownHosts = hostsForEnvironment(cloudflareEnv);
  const isLocalShape = ownHosts.length === 0;
  return [
    ...ownHosts,
    ...(isLocalShape ? ["localhost:*"] : []),
    ...(isLocalShape && dev ? ["app.test"] : []),
  ];
}

const CLOUDFLARE_ENV = import.meta.env.CLOUDFLARE_ENV;

/** Bare hosts this build recognizes as its own. */
export const CURRENT_ENVIRONMENT_HOSTS: readonly string[] =
  hostsForEnvironment(CLOUDFLARE_ENV);

/** Whether this build's `CLOUDFLARE_ENV` is `production`. */
export const IS_PRODUCTION_ENVIRONMENT: boolean =
  CLOUDFLARE_ENV === "production";

/** This build's `TRUSTED_ORIGINS`. */
export const TRUSTED_ORIGINS: string[] =
  trustedOriginsForEnvironment(CLOUDFLARE_ENV);

/** This build's `ALLOWED_HOSTS`. */
export const ALLOWED_HOSTS: string[] = allowedHostsForEnvironment(
  CLOUDFLARE_ENV,
  { dev: import.meta.env.DEV },
);

/**
 * The origin `request` was made to, or `null` when its host isn't on
 * `allowedHosts`. Always HTTPS except on loopback (`localhost`, `127.0.0.1`),
 * where local dev runs over plain HTTP.
 */
export function requestOrigin(
  request: Request,
  allowedHosts: readonly string[] = ALLOWED_HOSTS,
): string | null {
  const url = new URL(request.url);
  const host = request.headers.get("host") ?? url.host;
  if (!/^[a-z0-9.-]+(:\d+)?$/i.test(host)) return null;
  if (!hostnameInList(host, allowedHosts)) return null;
  const hostname = host.replace(/:\d+$/, "");
  const loopback = ["localhost", "127.0.0.1"].includes(hostname);
  return `${loopback ? url.protocol : "https:"}//${host}`;
}
