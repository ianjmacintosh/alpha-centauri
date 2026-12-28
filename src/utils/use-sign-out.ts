import { useState } from "react";
import { useNavigate, useRouter } from "@tanstack/react-router";

import { authClient } from "./auth-client";

const SIGN_OUT_FAILED = "We couldn't sign you out. Try again in a moment.";
const CONNECTION_FAILED =
  "Something went wrong. Check your connection and try again.";

export function useSignOut() {
  const navigate = useNavigate();
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function signOut() {
    if (pending) return;
    setError("");
    setPending(true);
    try {
      const { error: signOutError } = await authClient.signOut();
      if (signOutError) {
        setError(SIGN_OUT_FAILED);
        return;
      }
      await navigate({ to: "/" });
      await router.invalidate();
    } catch {
      setError(CONNECTION_FAILED);
    } finally {
      setPending(false);
    }
  }

  return { signOut, pending, error };
}
