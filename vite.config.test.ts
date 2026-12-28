import { describe, expect, it } from "vitest";

import {
  assertSafeProductionTurnstileKey,
  isTestTurnstileSiteKey,
  resolveTurnstileSiteKey,
  TEST_TURNSTILE_SITE_KEY,
  TURNSTILE_SITE_KEY_BY_ENV,
} from "./vite.config";

describe("resolveTurnstileSiteKey", () => {
  it("resolves the configured production key for CLOUDFLARE_ENV=production", () => {
    expect(resolveTurnstileSiteKey({ CLOUDFLARE_ENV: "production" })).toBe(
      TURNSTILE_SITE_KEY_BY_ENV.production,
    );
  });

  it("uses Cloudflare's always-pass test key for staging", () => {
    expect(resolveTurnstileSiteKey({ CLOUDFLARE_ENV: "staging" })).toBe(
      TEST_TURNSTILE_SITE_KEY,
    );
  });

  it("falls back to the test key when CLOUDFLARE_ENV is local, unset, or unrecognised", () => {
    expect(resolveTurnstileSiteKey({ CLOUDFLARE_ENV: "local" })).toBe(
      TEST_TURNSTILE_SITE_KEY,
    );
    expect(resolveTurnstileSiteKey({})).toBe(TEST_TURNSTILE_SITE_KEY);
    expect(resolveTurnstileSiteKey({ CLOUDFLARE_ENV: "qa" })).toBe(
      TEST_TURNSTILE_SITE_KEY,
    );
  });

  it("lets an explicit VITE_TURNSTILE_SITE_KEY override the map", () => {
    expect(
      resolveTurnstileSiteKey({
        CLOUDFLARE_ENV: "production",
        VITE_TURNSTILE_SITE_KEY: "0xEXPLICIToverride000",
      }),
    ).toBe("0xEXPLICIToverride000");
  });
});

describe("assertSafeProductionTurnstileKey", () => {
  it("detects Cloudflare test site keys", () => {
    expect(isTestTurnstileSiteKey(TEST_TURNSTILE_SITE_KEY)).toBe(true);
    expect(isTestTurnstileSiteKey("0x4AAAAAAArealSiteKey000")).toBe(false);
  });

  it("refuses production builds with a test key unless explicitly opted out", () => {
    expect(() =>
      assertSafeProductionTurnstileKey(
        { CLOUDFLARE_ENV: "production" },
        TEST_TURNSTILE_SITE_KEY,
      ),
    ).toThrow(/test Turnstile site key/i);

    expect(() =>
      assertSafeProductionTurnstileKey(
        { CLOUDFLARE_ENV: "production", ALLOW_TEST_TURNSTILE_KEY: "1" },
        TEST_TURNSTILE_SITE_KEY,
      ),
    ).not.toThrow();

    expect(() =>
      assertSafeProductionTurnstileKey(
        { CLOUDFLARE_ENV: "production" },
        "0x4AAAAAAArealSiteKey000",
      ),
    ).not.toThrow();

    expect(() =>
      assertSafeProductionTurnstileKey(
        { CLOUDFLARE_ENV: "staging" },
        TEST_TURNSTILE_SITE_KEY,
      ),
    ).not.toThrow();
  });
});
