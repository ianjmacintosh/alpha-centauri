import { describe, expect, it } from "vitest";

import {
  allowedHostsForEnvironment,
  hostsForEnvironment,
  isTrustedRequestOrigin,
  matchesHostPattern,
  PRODUCTION_HOSTS,
  requestOrigin,
  STAGING_HOSTS,
  trustedOriginsForEnvironment,
} from "./trusted-origins";

describe("trusted-origins", () => {
  it("scopes hosts strictly by CLOUDFLARE_ENV", () => {
    expect(hostsForEnvironment("production")).toEqual(PRODUCTION_HOSTS);
    expect(hostsForEnvironment("staging")).toEqual(STAGING_HOSTS);
    expect(hostsForEnvironment("local")).toEqual([]);
    expect(hostsForEnvironment(null)).toEqual([]);
    expect(hostsForEnvironment("unknown")).toEqual([]);
  });

  it("produces https trustedOrigins without localhost", () => {
    expect(trustedOriginsForEnvironment("production")).toEqual(
      PRODUCTION_HOSTS.map((h) => `https://${h}`),
    );
    expect(trustedOriginsForEnvironment("local")).toEqual([]);
  });

  it("adds localhost and dev test host only for local shapes", () => {
    expect(allowedHostsForEnvironment("production", { dev: true })).toEqual([
      ...PRODUCTION_HOSTS,
    ]);
    expect(allowedHostsForEnvironment("staging", { dev: true })).toEqual([
      ...STAGING_HOSTS,
    ]);
    expect(allowedHostsForEnvironment("local", { dev: false })).toEqual([
      "localhost:*",
    ]);
    expect(allowedHostsForEnvironment("local", { dev: true })).toEqual([
      "localhost:*",
      "app.test",
    ]);
  });

  it("matches single-label wildcard and numeric port patterns safely", () => {
    expect(
      matchesHostPattern(
        "ABC12345-text-alpha-centauri-staging.myorg.workers.dev",
        "*-text-alpha-centauri-staging.myorg.workers.dev",
      ),
    ).toBe(true);
    expect(
      matchesHostPattern(
        "evil.sub-text-alpha-centauri-staging.myorg.workers.dev",
        "*-text-alpha-centauri-staging.myorg.workers.dev",
      ),
    ).toBe(false);
    expect(
      matchesHostPattern(
        "other-worker.myorg.workers.dev",
        "*-text-alpha-centauri-staging.myorg.workers.dev",
      ),
    ).toBe(false);
    expect(matchesHostPattern("localhost:5174", "localhost:*")).toBe(true);
    expect(matchesHostPattern("localhost:evil.com", "localhost:*")).toBe(false);
  });

  it("validates mutating request Origin headers and rejects HTTP downgrades", () => {
    expect(isTrustedRequestOrigin(null, "localhost:5173", [])).toBe(false);
    expect(isTrustedRequestOrigin("not-a-url", "localhost:5173", [])).toBe(
      false,
    );
    expect(
      isTrustedRequestOrigin("http://localhost:5173", "localhost:5173", []),
    ).toBe(true);
    expect(
      isTrustedRequestOrigin("https://evil.example", "localhost:5173", []),
    ).toBe(false);
    // Non-loopback HTTP origins are rejected even when host matches.
    expect(
      isTrustedRequestOrigin("http://app.example.com", "app.example.com", [
        "https://app.example.com",
      ]),
    ).toBe(false);
    expect(
      isTrustedRequestOrigin("https://app.example.com", "app.example.com", []),
    ).toBe(true);
    // A Host header containing `*` must not act as a wildcard.
    expect(isTrustedRequestOrigin("https://evil.example", "*", [])).toBe(false);
    expect(
      isTrustedRequestOrigin("https://abc-stage.example.workers.dev", "other", [
        "https://*-stage.example.workers.dev",
      ]),
    ).toBe(true);
    expect(
      isTrustedRequestOrigin("http://abc-stage.example.workers.dev", "other", [
        "https://*-stage.example.workers.dev",
      ]),
    ).toBe(false);
  });

  it("resolves requestOrigin only for allowed hosts", () => {
    const allowed = ["localhost:*", "app.test", "example.com"];
    expect(
      requestOrigin(new Request("http://localhost:5173/api/me"), allowed),
    ).toBe("http://localhost:5173");
    expect(
      requestOrigin(new Request("http://example.com/api/me"), allowed),
    ).toBe("https://example.com");
    expect(
      requestOrigin(new Request("https://evil.example/api/me"), allowed),
    ).toBeNull();
  });
});
