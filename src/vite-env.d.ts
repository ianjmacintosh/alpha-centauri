/// <reference types="vite/client" />

interface ImportMetaEnv {
  /**
   * Cloudflare Turnstile **site** key (public — it ships in the client
   * bundle). Resolved from `TURNSTILE_SITE_KEY_BY_ENV` in `vite.config.ts`
   * based on `CLOUDFLARE_ENV` (see docs/deployment.md).
   */
  readonly VITE_TURNSTILE_SITE_KEY: string;
  /**
   * Which Workers Builds environment this bundle was built for — `production`
   * or `staging` set by that project's Build command, or `local` under
   * `npm run dev`. `null` in any build that didn't run through `vite.config.ts`
   * (e.g. vitest-pool-workers), which `hostsForEnvironment` treats as `local`.
   */
  readonly CLOUDFLARE_ENV: string | null;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
