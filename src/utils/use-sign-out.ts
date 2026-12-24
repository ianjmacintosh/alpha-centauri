import { useState } from "react";
import { useNavigate, useRouter } from "@tanstack/react-router";

import { authClient } from "./auth-client";

const SIGN_OUT_FAILED = "We couldn't sign you out. Try again in a moment.";
const CONNECTION_FAILED =
  "Something went wrong. Check your connection and try again.";

export function useSignOut(onBeforeNavigate?: () => void) {
  const navigate = useNavigate();
  const router = useRouter();
  const [error, setError] = useState("");

  async function signOut() {
    setError("");
    try {
      const { error: signOutError } = await authClient.signOut();
      if (signOutError) {
        setError(SIGN_OUT_FAILED);
        return;
      }
      onBeforeNavigate?.();
      await router.invalidate();
      void navigate({ to: "/" });
    } catch {
      setError(CONNECTION_FAILED);
    }
  }

  return { signOut, error };
}
