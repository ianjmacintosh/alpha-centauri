/**
 * Every recipient email address used anywhere in unit, Worker, or E2E tests.
 * All addresses live on Resend's non-deliverable sink domain (`resend.dev`)
 * so no test can ever send mail to a real inbox. Never write a literal
 * recipient address in a test — add an entry here and reference `TEST_EMAILS`.
 */
export const TEST_EMAILS = {
  // --- Unit tests ---
  senderDefault: "delivered+sender-default@resend.dev",
  senderSecond: "delivered+sender-second@resend.dev",
  deleteLinkRecipient: "delivered+delete-link@resend.dev",

  // --- Worker integration tests ---
  workerSignIn: "delivered+worker-sign-in@resend.dev",
  workerFixedCode: "delivered+worker-fixed+e2e-test@resend.dev",
  workerNoMarker: "delivered+worker-no-marker@resend.dev",
  workerDelete: "delivered+worker-delete@resend.dev",
  workerSessions: "delivered+worker-sessions@resend.dev",
  workerResendMsw: "delivered+worker-resend-msw@resend.dev",
  workerProbeUnknown: "delivered+worker-probe-unknown@resend.dev",
  workerProbeKnown: "delivered+worker-probe-known@resend.dev",
  workerRateIp: "delivered+worker-rate-ip@resend.dev",
  workerRateEmail: "delivered+worker-rate-email@resend.dev",
  workerRateDailyA: "delivered+worker-rate-daily-a@resend.dev",
  workerRateDailyB: "delivered+worker-rate-daily-b@resend.dev",
  workerRateExempt: "delivered+worker-rate-exempt@resend.dev",

  // --- E2E tests ---
  e2eLogin: "delivered+e2e-login+e2e-test@resend.dev",
  e2eDeleteAccount: "delivered+e2e-delete+e2e-test@resend.dev",
  e2eRedirect: "delivered+e2e-redirect+e2e-test@resend.dev",
  e2eSignedInInfo: "delivered+e2e-signed-in-info+e2e-test@resend.dev",

  // --- Deployed smoke test (deliberately no +e2e-test@ marker) ---
  deploySmoke: "delivered+deploy-smoke@resend.dev",
} as const;

export type TestEmail = (typeof TEST_EMAILS)[keyof typeof TEST_EMAILS];

/** Resend's shared onboarding sender address for sender unit tests. */
export const TEST_FROM = "onboarding@resend.dev";
