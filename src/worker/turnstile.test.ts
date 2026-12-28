import { afterEach, describe, expect, it, vi } from "vitest";

import { verifyTurnstile } from "./turnstile";

describe("verifyTurnstile", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("fails closed without fetching when token is missing or oversized", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    expect(
      await verifyTurnstile({ secret: "s", token: null, remoteIp: null }),
    ).toBe(false);
    expect(
      await verifyTurnstile({
        secret: "s",
        token: "x".repeat(2049),
        remoteIp: null,
      }),
    ).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("returns true when siteverify succeeds and action/hostname match", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          success: true,
          action: "send-otp",
          hostname: "app.example.com",
        }),
        { status: 200 },
      ),
    );

    expect(
      await verifyTurnstile({
        secret: "secret",
        token: "valid-token",
        remoteIp: "203.0.113.10",
        expectedAction: "send-otp",
        allowedHostnames: ["app.example.com"],
      }),
    ).toBe(true);
  });

  it("fails closed on action mismatch, hostname mismatch, HTTP error, or network throw", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          action: "other-action",
          hostname: "app.example.com",
        }),
      ),
    );
    expect(
      await verifyTurnstile({
        secret: "s",
        token: "tok",
        remoteIp: null,
        expectedAction: "send-otp",
      }),
    ).toBe(false);

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          action: "send-otp",
          hostname: "evil.example",
        }),
      ),
    );
    expect(
      await verifyTurnstile({
        secret: "s",
        token: "tok",
        remoteIp: null,
        allowedHostnames: ["app.example.com"],
      }),
    ).toBe(false);

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response("error", { status: 500 }),
    );
    expect(
      await verifyTurnstile({ secret: "s", token: "tok", remoteIp: null }),
    ).toBe(false);

    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new Error("timeout"));
    expect(
      await verifyTurnstile({ secret: "s", token: "tok", remoteIp: null }),
    ).toBe(false);
  });
});
