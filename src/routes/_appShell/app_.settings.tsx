import { useState } from "react";
import { createFileRoute, redirect } from "@tanstack/react-router";

import type { BrowserSession, SessionsResponse } from "../../shared/types";
import { authClient } from "../../utils/auth-client";

export const Route = createFileRoute("/_appShell/app_/settings")({
  loader: async ({ abortController, location }) => {
    const res = await fetch("/api/sessions", {
      signal: abortController.signal,
    }).catch(() => null);
    if (res?.status === 401) {
      throw redirect({
        to: "/login",
        search: { redirect: location.href },
      });
    }
    if (!res || !res.ok) {
      return {
        sessions: [] as BrowserSession[],
        loadError: "Could not load active sessions.",
      };
    }
    const data = (await res.json()) as SessionsResponse;
    return { sessions: data.sessions, loadError: "" };
  },
  pendingComponent: () => (
    <section className="stack">
      <h1>Settings</h1>
      <p>Loading settings…</p>
    </section>
  ),
  component: SettingsPage,
});

type DeleteStep = "resting" | "confirming" | "sent";

const DELETE_REQUEST_FAILED =
  "We couldn't start account deletion. Try again in a few minutes.";
const CONNECTION_FAILED =
  "Something went wrong. Check your connection and try again.";

function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

function SettingsPage() {
  const { email } = Route.useRouteContext();
  const loaderData = Route.useLoaderData();
  const [revokedSessionIds, setRevokedSessionIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [actionError, setActionError] = useState("");
  const [endingSessionIds, setEndingSessionIds] = useState<Set<string>>(
    () => new Set(),
  );

  const [deleteStep, setDeleteStep] = useState<DeleteStep>("resting");
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  const sessions = loaderData.sessions.filter(
    (s) => !revokedSessionIds.has(s.id),
  );
  const sessionsError = actionError || loaderData.loadError;

  async function handleEndSession(sessionId: string) {
    setEndingSessionIds((prev) => new Set(prev).add(sessionId));
    setActionError("");
    try {
      const res = await fetch(
        `/api/sessions/${encodeURIComponent(sessionId)}`,
        {
          method: "DELETE",
        },
      );
      if (!res.ok) {
        setActionError("Could not sign out that session.");
        return;
      }
      setRevokedSessionIds((prev) => new Set(prev).add(sessionId));
    } catch {
      setActionError(CONNECTION_FAILED);
    } finally {
      setEndingSessionIds((prev) => {
        const next = new Set(prev);
        next.delete(sessionId);
        return next;
      });
    }
  }

  async function handleConfirmDelete() {
    setDeleting(true);
    setDeleteError("");
    try {
      const { error } = await authClient.deleteUser({ callbackURL: "/" });
      if (error) {
        setDeleteError(error.message || DELETE_REQUEST_FAILED);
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
            {sessions.map((session) => {
              const isEnding = endingSessionIds.has(session.id);
              return (
                <li key={session.id} className="row">
                  <span
                    title={`Signed in ${formatTimestamp(session.signedInAt)}`}
                  >
                    {session.device}
                    {session.current ? " (this browser)" : ""} — last active{" "}
                    {formatTimestamp(session.lastActiveAt)}
                  </span>
                  {!session.current ? (
                    <button
                      type="button"
                      disabled={isEnding}
                      onClick={() => void handleEndSession(session.id)}
                    >
                      {isEnding ? "Signing out…" : "Sign out"}
                    </button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : !sessionsError ? (
          <p>No active sessions.</p>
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
