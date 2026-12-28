import { expect, test } from "@playwright/test";

import { TEST_EMAILS } from "../test/emails";
import { exemptFromRateLimits } from "./rate-limit-exemption";
import { signIn } from "./sign-in";

test.describe("authentication and account lifecycle", () => {
  test("redirects unauthenticated /app visits to /login and completes UI sign-in", async ({
    page,
  }) => {
    await exemptFromRateLimits(page);

    await page.goto("/app");
    await expect(page).toHaveURL(/\/login\?redirect=%2Fapp/);

    await page.getByLabel("Email address").fill(TEST_EMAILS.e2eLogin);
    const sendButton = page.getByRole("button", { name: "Send Code" });
    await expect(sendButton).toBeEnabled({ timeout: 20_000 });
    await sendButton.click();

    await expect(page.getByLabel("Six-digit code")).toBeVisible();
    await page.getByLabel("Six-digit code").fill("000000");
    await page.getByRole("button", { name: "Verify and Sign In" }).click();

    await expect(page).toHaveURL(/\/app$/);
    await expect(
      page.getByText(`Signed in as ${TEST_EMAILS.e2eLogin}.`),
    ).toBeVisible();
  });

  test("keeps signed-in nav on public pages and signs out cleanly", async ({
    page,
  }) => {
    await signIn(page, TEST_EMAILS.e2eSignedInInfo);

    await page.goto("/privacy");
    await expect(page.getByRole("button", { name: "Log out" })).toBeVisible();
    await page.getByRole("button", { name: "Log out" }).click();

    await expect(page).toHaveURL(/\/$/);
    await expect(
      page.getByRole("link", { name: "Sign in", exact: true }),
    ).toBeVisible();
  });

  test("lists active sessions and deletes account via emailed confirmation link", async ({
    page,
  }) => {
    await exemptFromRateLimits(page);
    await signIn(page, TEST_EMAILS.e2eDeleteAccount);

    await page.goto("/app/settings");
    await expect(page.getByText("(this browser)")).toBeVisible();

    await page.getByRole("button", { name: "Delete account" }).click();
    await page.getByRole("button", { name: "Send confirmation email" }).click();
    await expect(page.getByText("Check your email")).toBeVisible();

    const linkRes = await page.request.get(
      `/api/test/last-delete-link?email=${encodeURIComponent(TEST_EMAILS.e2eDeleteAccount)}`,
    );
    expect(linkRes.status()).toBe(200);
    const { url } = (await linkRes.json()) as { url: string };

    await page.goto(url);
    await expect(page).toHaveURL(/\/$/);

    await page.goto("/app");
    await expect(page).toHaveURL(/\/login/);
  });
});
