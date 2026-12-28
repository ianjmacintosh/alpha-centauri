import { createAuthClient } from "better-auth/client";
import { emailOTPClient } from "better-auth/client/plugins";

/**
 * Browser-side Better Auth client. Same-origin (`/api/auth`), matching where
 * the Worker mounts Better Auth in `src/worker/auth.ts`.
 */
export const authClient = createAuthClient({
  plugins: [emailOTPClient()],
});
