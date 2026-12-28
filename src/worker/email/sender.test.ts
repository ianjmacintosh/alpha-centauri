import { afterEach, describe, expect, it, vi } from "vitest";

import { TEST_EMAILS, TEST_FROM } from "../../../test/emails";
import {
  createEmailSender,
  MockEmailSender,
  ResendEmailSender,
} from "./sender";
import { signInLink } from "./sign-in-html";

describe("email sender", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("picks MockEmailSender when RESEND_API_KEY is absent and ResendEmailSender when present", () => {
    expect(createEmailSender({})).toBeInstanceOf(MockEmailSender);
    expect(createEmailSender({ RESEND_API_KEY: "re_test" })).toBeInstanceOf(
      ResendEmailSender,
    );
  });

  it("records OTP and delete links in MockEmailSender without logging", async () => {
    const logSpy = vi.spyOn(console, "log");
    const sender = new MockEmailSender();
    await sender.sendOtp({
      to: TEST_EMAILS.senderDefault,
      otp: "123456",
      type: "sign-in",
      origin: "https://app.test",
    });
    await sender.sendDeleteAccountVerification({
      to: TEST_EMAILS.deleteLinkRecipient,
      url: "https://app.test/api/auth/delete-user/callback?token=tok",
    });

    expect(sender.sent).toHaveLength(1);
    expect(sender.sent[0].otp).toBe("123456");
    expect(sender.deleteLinksSent).toHaveLength(1);
    expect(logSpy).not.toHaveBeenCalled();
  });

  it("POSTs expected payload through ResendEmailSender and throws on non-2xx", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: "1" })))
      .mockResolvedValueOnce(new Response("bad key", { status: 401 }));

    const sender = new ResendEmailSender({
      apiKey: "re_secret",
      from: TEST_FROM,
    });

    await sender.sendOtp({
      to: TEST_EMAILS.senderSecond,
      otp: "654321",
      type: "sign-in",
      origin: "https://app.test",
    });

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [, init] = fetchSpy.mock.calls[0];
    const body = JSON.parse(String(init?.body)) as {
      from: string;
      to: string;
      text: string;
      html: string;
    };
    expect(body.from).toBe(TEST_FROM);
    expect(body.to).toBe(TEST_EMAILS.senderSecond);
    expect(body.text).toContain("654321");
    expect(body.html).toContain("#email=");

    await expect(
      sender.sendOtp({
        to: TEST_EMAILS.senderSecond,
        otp: "654321",
        type: "sign-in",
        origin: "https://app.test",
      }),
    ).rejects.toThrow(/401/);
  });

  it("places email and OTP in the URL fragment for signInLink", () => {
    const link = signInLink(
      "https://app.test",
      TEST_EMAILS.senderDefault,
      "123456",
    );
    const parsed = new URL(link);
    expect(parsed.pathname).toBe("/login");
    expect(parsed.search).toBe("");
    const hashParams = new URLSearchParams(parsed.hash.slice(1));
    expect(hashParams.get("email")).toBe(TEST_EMAILS.senderDefault);
    expect(hashParams.get("code")).toBe("123456");
  });
});
