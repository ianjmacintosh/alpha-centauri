import { defineConfig } from "vitest/config";

// Two suites, run together by `npm run test:unit`:
//   - unit    — plain Vitest for components and pure modules
//   - workers — Seam 1: the Worker's fetch handler driven inside workerd
//               with real bindings (see vitest.workers.config.ts)
export default defineConfig({
  test: {
    projects: ["./vitest.unit.config.ts", "./vitest.workers.config.ts"],
    // Better Auth 1.7.30 turns rejected email-OTP and delete-user calls into
    // normal HTTP responses — the Seam 1 tests assert the resulting 3xx/4xx
    // and pass — but routes those paths through `AsyncLocalStorage.run()`,
    // returning the rejected promise one microtask before the outer `.catch`
    // adopts it. workerd's rejection tracker reports that transient gap even
    // though the rejection is handled.
    //
    // Ignore *only* those exact handled paths. Any other unhandled error still
    // fails the run. Revisit on any `better-auth` version bump (pinned at
    // 1.7.30 in package.json).
    //
    // Must live on the root config; `projects[].test.onUnhandledError` is not
    // consulted for rejections surfaced by the pool-workers project.
    onUnhandledError(error) {
      const e = error as {
        name?: string;
        body?: { code?: string };
        statusCode?: number;
        errorStack?: unknown;
      };
      const verifyErrorCodes = [
        "INVALID_OTP",
        "OTP_EXPIRED",
        "TOO_MANY_ATTEMPTS",
      ];
      const isHandledEmailOtpRejection =
        e.name === "APIError" &&
        !!e.body?.code &&
        verifyErrorCodes.includes(e.body.code) &&
        typeof e.errorStack === "string" &&
        e.errorStack.includes("email-otp");

      if (isHandledEmailOtpRejection) return false;

      const isHandledDeleteUserRejection =
        typeof e.errorStack === "string" &&
        e.errorStack.includes("routes/update-user.mjs") &&
        (e.statusCode === 302 || e.statusCode === 404);

      if (isHandledDeleteUserRejection) return false;
    },
  },
});
