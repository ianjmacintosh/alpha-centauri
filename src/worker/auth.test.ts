import { describe, expect, it } from "vitest";

import { TEST_EMAILS } from "../../test/emails";
import { buildTestLoginOTP } from "./auth";
import type { WorkerEnv } from "./env";

function envWith(overrides: Partial<WorkerEnv> = {}): WorkerEnv {
  return {
    DB: {} as D1Database,
    ASSETS: {} as Fetcher,
    BETTER_AUTH_SECRET: "secret",
    TURNSTILE_SECRET_KEY: "turnstile",
    ...overrides,
  };
}

describe("buildTestLoginOTP", () => {
  it("returns 000000 for +e2e-test@ addresses when TEST_LOGIN_ENABLED is true", () => {
    const gen = buildTestLoginOTP(envWith({ TEST_LOGIN_ENABLED: "true" }));
    expect(gen({ email: TEST_EMAILS.workerFixedCode })).toBe("000000");
    expect(gen({ email: TEST_EMAILS.workerFixedCode.toUpperCase() })).toBe(
      "000000",
    );
  });

  it("returns undefined for non-marker addresses even when enabled", () => {
    const gen = buildTestLoginOTP(envWith({ TEST_LOGIN_ENABLED: "true" }));
    expect(gen({ email: TEST_EMAILS.workerNoMarker })).toBeUndefined();
  });

  it("returns undefined for all addresses when TEST_LOGIN_ENABLED is absent or false", () => {
    expect(
      buildTestLoginOTP(envWith())({ email: TEST_EMAILS.workerFixedCode }),
    ).toBeUndefined();
    expect(
      buildTestLoginOTP(envWith({ TEST_LOGIN_ENABLED: "false" }))({
        email: TEST_EMAILS.workerFixedCode,
      }),
    ).toBeUndefined();
  });
});
