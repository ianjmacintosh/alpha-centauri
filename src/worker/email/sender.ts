/**
 * Narrow email-sender interface used by the auth layer, with two
 * implementations:
 *
 *  - `ResendEmailSender` — active when `RESEND_API_KEY` is set.
 *  - `MockEmailSender` — active when `RESEND_API_KEY` is absent (default for
 *    local dev and keyless previews). Records sends in memory and never logs
 *    one-time codes or deletion links to stdout/Worker logs.
 */

import { APP_NAME, EMAIL_FROM } from "../../shared/app-config";
import { signInHtml } from "./sign-in-html";

export { APP_NAME, EMAIL_FROM };

export type OtpEmailType =
  | "sign-in"
  | "email-verification"
  | "forget-password"
  | "change-email";

export interface OtpEmail {
  /** Recipient address (already lower-cased by Better Auth). */
  to: string;
  /** The 6-digit code in the clear. */
  otp: string;
  /** Which flow triggered it. Only `sign-in` is reachable by default. */
  type: OtpEmailType;
  /** The app's origin for this request (used for the sign-in link). */
  origin: string;
}

export interface DeleteAccountEmail {
  /** Recipient address (already lower-cased by Better Auth). */
  to: string;
  /** One-time confirmation GET URL to `/api/auth/delete-user/callback?token=…`. */
  url: string;
}

export interface EmailSender {
  sendOtp(email: OtpEmail): Promise<void>;
  sendDeleteAccountVerification(email: DeleteAccountEmail): Promise<void>;
}

export interface EmailSenderEnv {
  /** Present => `ResendEmailSender`; absent => `MockEmailSender`. */
  RESEND_API_KEY?: string;
}

/**
 * No-network sender: keeps a bounded history in memory and delivers nothing.
 * Never logs credentials (OTPs or deletion URLs) to console.
 */
export class MockEmailSender implements EmailSender {
  static readonly HISTORY = 50;

  readonly sent: OtpEmail[] = [];
  readonly deleteLinksSent: DeleteAccountEmail[] = [];

  async sendOtp(email: OtpEmail): Promise<void> {
    this.sent.push({ ...email });
    if (this.sent.length > MockEmailSender.HISTORY) this.sent.shift();
  }

  async sendDeleteAccountVerification(
    email: DeleteAccountEmail,
  ): Promise<void> {
    this.deleteLinksSent.push({ ...email });
    if (this.deleteLinksSent.length > MockEmailSender.HISTORY) {
      this.deleteLinksSent.shift();
    }
  }

  clear(): void {
    this.sent.length = 0;
    this.deleteLinksSent.length = 0;
  }
}

const RESEND_ENDPOINT = "https://api.resend.com/emails";
const RESEND_TIMEOUT_MS = 10_000;

export class ResendEmailSender implements EmailSender {
  #apiKey: string;
  #from: string;

  constructor(config: { apiKey: string; from: string }) {
    this.#apiKey = config.apiKey;
    this.#from = config.from;
  }

  async sendOtp({ to, otp, type, origin }: OtpEmail): Promise<void> {
    await this.#send({
      to,
      subject: subjectFor(type),
      text: bodyFor(otp),
      html: signInHtml(APP_NAME, origin, to, otp),
      kind: `${type} email`,
    });
  }

  async sendDeleteAccountVerification({
    to,
    url,
  }: DeleteAccountEmail): Promise<void> {
    await this.#send({
      to,
      subject: DELETE_ACCOUNT_SUBJECT,
      text: deleteAccountBody(url),
      kind: "account-deletion email",
    });
  }

  async #send(msg: {
    to: string;
    subject: string;
    text: string;
    html?: string;
    kind: string;
  }): Promise<void> {
    const res = await fetch(RESEND_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.#apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: this.#from,
        to: msg.to,
        subject: msg.subject,
        text: msg.text,
        html: msg.html,
      }),
      signal: AbortSignal.timeout(RESEND_TIMEOUT_MS),
    });

    if (!res.ok) {
      throw new Error(`Resend rejected the ${msg.kind} (${res.status})`);
    }
  }
}

function subjectFor(type: OtpEmailType): string {
  return type === "sign-in"
    ? `Your ${APP_NAME} sign-in code`
    : `Your ${APP_NAME} verification code`;
}

function bodyFor(otp: string): string {
  return `Your ${APP_NAME} code is ${otp}. It expires in 60 minutes.`;
}

export const DELETE_ACCOUNT_SUBJECT = `Confirm your ${APP_NAME} account deletion`;

function deleteAccountBody(url: string): string {
  return (
    `Click this link to permanently delete your ${APP_NAME} account and ` +
    `everything in it: ${url}\n\n` +
    `The link expires in 24 hours. If you didn't ask to delete your ` +
    `account, ignore this email — nothing will happen.`
  );
}

let sharedMockSender: MockEmailSender | undefined;

export function getMockSender(): MockEmailSender {
  sharedMockSender ??= new MockEmailSender();
  return sharedMockSender;
}

/**
 * Choose an `EmailSender` from `RESEND_API_KEY` presence: present =>
 * `ResendEmailSender`, absent => shared `MockEmailSender`.
 */
export function createEmailSender(env: EmailSenderEnv): EmailSender {
  if (env.RESEND_API_KEY) {
    return new ResendEmailSender({
      apiKey: env.RESEND_API_KEY,
      from: EMAIL_FROM,
    });
  }

  return getMockSender();
}
