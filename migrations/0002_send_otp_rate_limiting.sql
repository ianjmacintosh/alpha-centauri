-- Rate limiting tables for outbound auth emails (send-OTP and account deletion):
--
--   "rateLimit"        Better Auth's own DB-backed per-IP/path limiter.
--   "otpSendThrottle"  Per-target-email fixed-window limiter.
--   "otpSendDaily"     App-wide per-UTC-day cap guarding the shared email quota.

create table "rateLimit" ("id" text not null primary key, "key" text not null unique, "count" integer not null, "lastRequest" integer not null);

create table "otpSendThrottle" ("email" text not null primary key, "count" integer not null, "windowStart" integer not null);

create table "otpSendDaily" ("day" text not null primary key, "count" integer not null);
