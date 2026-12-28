import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";

import { authClient } from "../../utils/auth-client";

export const Route = createFileRoute("/_appShell/app_/settings")({
  component: SettingsPage,
});

interface BrowserSession {
  id: string;
  device: string;
  current: boolean;
  signedInAt: string;
  lastActiveAt: string;
}

type DeleteStep = "resting" | "confirming" | "sent";

const DELETE_REQUEST_FAILED =
  "We couldn't start account deletion. Try again in a few minutes.";
const CONNECTION_FAILED =
  "Something went wrong. Check your connection and try again.";

function SettingsPage() {
  const { email } = Route.useRouteContext();
  const [sessions, setSessions] = useState<BrowserSession[]>([]);
  const [sessionsError, setSessionsError] = useState("");
  const [endingSessionId, setEndingSessionId] = useState<string | null>(null);

  const [deleteStep, setDeleteStep] = useState<DeleteStep>("resting");
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  useEffect(() => {
    let active = true;
    void fetch("/api/sessions")
      .then(async (res) => {
        if (!active) return;
        if (!res.ok) {
          setSessionsError("Could not load active sessions.");
          return;
        }
        const data = (await res.json()) as { sessions: BrowserSession[] };
        setSessions(data.sessions);
      })
      .catch(() => {
        if (active) setSessionsError("Could not load active sessions.");
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleEndSession(sessionId: string) {
    setEndingSessionId(sessionId);
    setSessionsError("");
    try {
      const res = await fetch(
        `/api/sessions/${encodeURIComponent(sessionId)}`,
        {
          method: "DELETE",
        },
      );
      if (!res.ok) {
        setSessionsError("Could not sign out that session.");
        return;
      }
      setSessions((prev) => prev.filter((s) => s.id !== sessionId));
    } catch {
      setSessionsError(CONNECTION_FAILED);
    } finally {
      setEndingSessionId(null);
    }
  }

  async function handleConfirmDelete() {
    setDeleting(true);
    setDeleteError("");
    try {
      const { error } = await authClient.deleteUser({ callbackURL: "/" });
      if (error) {
        setDeleteError(DELETE_REQUEST_FAILED);
        return;
      }
      setDeleteStep("sent");
    } catch {
      setDeleteError(CONNECTION_FAILED);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <section className="stack">
      <h1>Settings</h1>

      <section className="stack">
        <h2>Account</h2>
        <p>
          Signed in as <strong>{email}</strong>
        </p>
      </section>

      <section className="stack">
        <h2>Active sessions</h2>
        {sessionsError ? (
          <p role="alert" className="error-text">
            {sessionsError}
          </p>
        ) : null}
        {sessions.length > 0 ? (
          <ul>
            {sessions.map((session) => (
              <li key={session.id} className="row">
                <span>
                  {session.device}
                  {session.current ? " (this browser)" : ""}
                </span>
                {!session.current ? (
                  <button
                    type="button"
                    disabled={endingSessionId === session.id}
                    onClick={() => void handleEndSession(session.id)}
                  >
                    {endingSessionId === session.id
                      ? "Signing out…"
                      : "Sign out"}
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      <section className="stack">
        <h2>Delete account</h2>
        {deleteError ? (
          <p role="alert" className="error-text">
            {deleteError}
          </p>
        ) : null}
        {deleteStep === "resting" ? (
          <div>
            <button type="button" onClick={() => setDeleteStep("confirming")}>
              Delete account
            </button>
          </div>
        ) : null}
        {deleteStep === "confirming" ? (
          <div className="stack">
            <p>
              We will email a confirmation link to <strong>{email}</strong>.
              Nothing is deleted until you open that link.
            </p>
            <div className="row">
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleConfirmDelete()}
              >
                {deleting ? "Sending…" : "Send confirmation email"}
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeleteStep("resting")}
              >
                Cancel
              </button>
            </div>
          </div>
        ) : null}
        {deleteStep === "sent" ? (
          <p>
            Check your email at <strong>{email}</strong> for a confirmation link
            to finish deleting your account.
          </p>
        ) : null}
      </section>
    </section>
  );
}
