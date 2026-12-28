-- Indexes to avoid full-table scans on active-session queries and scheduled
-- expiration cleanup across auth and rate-limiting tables.

create index "otpSendThrottle_windowStart_idx" on "otpSendThrottle" ("windowStart");

create index "session_userId_expiresAt_idx" on "session" ("userId", "expiresAt");

create index "session_expiresAt_idx" on "session" ("expiresAt");

create index "verification_expiresAt_idx" on "verification" ("expiresAt");

create index "rateLimit_lastRequest_idx" on "rateLimit" ("lastRequest");
