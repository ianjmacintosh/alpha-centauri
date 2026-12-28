/**
 * Shared API payload contracts between the Worker and the React frontend.
 */

export interface SessionUser {
  email: string;
}

export interface BrowserSession {
  id: string;
  /** Human-readable browser/OS label, e.g. "Chrome on macOS". */
  device: string;
  current: boolean;
  signedInAt: string;
  lastActiveAt: string;
}

export interface SessionsResponse {
  sessions: BrowserSession[];
}
