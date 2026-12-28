/**
 * Single source of truth for app identity and canonical domain.
 * Update these values once during project initialization (`/launch-project`).
 */
export const APP_NAME = "text-alpha-centauri";

/** Canonical production custom domain (no scheme). */
export const PRODUCTION_DOMAIN = "text-alpha-centauri.example.com";

/** Default transactional sender address (must match a verified Resend domain). */
export const EMAIL_FROM = `noreply@${PRODUCTION_DOMAIN}`;
