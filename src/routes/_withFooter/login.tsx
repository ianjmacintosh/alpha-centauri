import { useEffect, useRef, useState } from "react";
import {
  createFileRoute,
  redirect,
  useLocation,
  useNavigate,
  useRouter,
} from "@tanstack/react-router";
import { Turnstile, type TurnstileInstance } from "@marsidev/react-turnstile";

import { authClient } from "../../utils/auth-client";
import { parseReturnTo } from "../../utils/return-to";

export const Route = createFileRoute("/_withFooter/login")({
  validateSearch: (search: Record<string, unknown>): { redirect?: string } => ({
    redirect: parseReturnTo(search.redirect),
  }),
  beforeLoad: ({ context, search }) => {
    if (context.email) {
      throw redirect({ href: search.redirect ?? "/app" });
    }
  },
  component: Login,
});

type Step = "email" | "code";

/**
 * The sign-in email links to `/login#email=...&code=...`. Fragments stay out
 * of server logs and Referer headers; this helper only prefills the form so
 * automated mail scanners cannot burn the code.
 */
function parseSignInLink(hash: string): { email: string; code: string } | null {
  const cleaned = hash.startsWith("#") ? hash.slice(1) : hash;
  const params = new URLSearchParams(cleaned);
  const email = params.get("email");
  const code = params.get("code");
  if (!email || !code || !/^\d{6}$/.test(code)) return null;
  return { email, code };
}

const TURNSTILE_SITE_KEY = import.meta.env.VITE_TURNSTILE_SITE_KEY;
if (!TURNSTILE_SITE_KEY) {
  console.error(
    "VITE_TURNSTILE_SITE_KEY is not set — the sign-in challenge cannot render. " +
      "Check TURNSTILE_SITE_KEY_BY_ENV in vite.config.ts (see docs/deployment.md).",
  );
}

const TURNSTILE_INCOMPLETE = "Complete the challenge, then try again.";
const TURNSTILE_UNAVAILABLE =
  "Bot check could not load. Reload the page and try again.";
const SEND_FAILED = "We couldn't send a code right now. Try again in a moment.";
const VERIFY_FAILED = "That code didn't work. Check it or request a new one.";
const CONNECTION_FAILED =
  "Something went wrong. Check your connection and try again.";

function Login() {
  const navigate = useNavigate();
  const router = useRouter();
  const { redirect: returnTo } = Route.useSearch();
  const hash = useLocation({ select: (loc) => loc.hash });

  const initialLink = parseSignInLink(hash);
  const [step, setStep] = useState<Step>(initialLink ? "code" : "email");
  const [email, setEmail] = useState(initialLink?.email ?? "");
  const [code, setCode] = useState(initialLink?.code ?? "");
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileError, setTurnstileError] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const turnstileRef = useRef<TurnstileInstance | undefined>(undefined);
  const codeInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (step === "code") {
      codeInputRef.current?.focus();
    }
  }, [step]);

  async function handleSendCode(e: React.FormEvent) {
    e.preventDefault();
    if (pending) return;

    const trimmed = email.trim();
    if (!trimmed) {
      setError("Enter your email address.");
      return;
    }
    if (!turnstileToken) {
      setError(turnstileError ? TURNSTILE_UNAVAILABLE : TURNSTILE_INCOMPLETE);
      return;
    }

    setError("");
    setPending(true);
    try {
      const { error: sendError } =
        await authClient.emailOtp.sendVerificationOtp(
          { email: trimmed, type: "sign-in" },
          { headers: { "x-turnstile-token": turnstileToken } },
        );
      // Turnstile tokens are single-use; always reset after an attempt.
      setTurnstileToken(null);
      turnstileRef.current?.reset();

      if (sendError) {
        setError(sendError.message || SEND_FAILED);
        return;
      }

      setEmail(trimmed);
      setCode("");
      setStep("code");
    } catch {
      setTurnstileToken(null);
      turnstileRef.current?.reset();
      setError(CONNECTION_FAILED);
    } finally {
      setPending(false);
    }
  }

  async function handleVerifyCode(e: React.FormEvent) {
    e.preventDefault();
    if (pending) return;

    const digits = code.trim();
    if (!/^\d{6}$/.test(digits)) {
      setError("Enter the 6-digit code from your email.");
      return;
    }

    setError("");
    setPending(true);
    try {
      const { error: verifyError } = await authClient.signIn.emailOtp({
        email,
        otp: digits,
      });
      if (verifyError) {
        setCode("");
        setError(verifyError.message || VERIFY_FAILED);
        setPending(false);
        codeInputRef.current?.focus();
        return;
      }

      await router.invalidate();
      void navigate({ href: returnTo ?? "/app" });
    } catch {
      setError(CONNECTION_FAILED);
      setPending(false);
    }
  }

  function handleRequestNewCode() {
    setError("");
    setCode("");
    setTurnstileToken(null);
    setTurnstileError(false);
    setStep("email");
  }

  return (
    <section className="stack">
      <h1>Sign in</h1>
      {error ? (
        <p role="alert" className="error-text">
          {error}
        </p>
      ) : null}

      {step === "email" ? (
        <form onSubmit={(e) => void handleSendCode(e)} className="stack">
          <p>
            Enter your email address and we will send you a 6-digit sign-in
            code. New accounts are created automatically when you verify.
          </p>
          <label className="stack">
            <span>Email address</span>
            <input
              type="email"
              name="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={pending}
            />
          </label>
          {TURNSTILE_SITE_KEY ? (
            <Turnstile
              ref={turnstileRef}
              siteKey={TURNSTILE_SITE_KEY}
              options={{ action: "send-otp" }}
              onSuccess={(token) => {
                setTurnstileToken(token);
                setTurnstileError(false);
              }}
              onExpire={() => setTurnstileToken(null)}
              onError={() => {
                setTurnstileToken(null);
                setTurnstileError(true);
              }}
            />
          ) : null}
          <div>
            <button type="submit" disabled={pending || !turnstileToken}>
              {pending
                ? "Sending…"
                : !turnstileToken
                  ? "Verifying…"
                  : "Send Code"}
            </button>
          </div>
        </form>
      ) : (
        <form onSubmit={(e) => void handleVerifyCode(e)} className="stack">
          <p>
            Enter the 6-digit code sent to <strong>{email}</strong>.
          </p>
          <label className="stack">
            <span>Six-digit code</span>
            <input
              ref={codeInputRef}
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              required
              value={code}
              onChange={(e) =>
                setCode(e.target.value.replace(/\D/g, "").slice(0, 6))
              }
              disabled={pending}
            />
          </label>
          <div className="row">
            <button type="submit" disabled={pending}>
              {pending ? "Verifying…" : "Verify and Sign In"}
            </button>
            <button
              type="button"
              onClick={handleRequestNewCode}
              disabled={pending}
            >
              Request a new code
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
