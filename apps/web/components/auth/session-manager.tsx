"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ApiError, apiRequest } from "../../lib/api-client";
import { queryStore } from "../../lib/query-store";
import { Button, Feedback } from "../ui";

interface Session {
  id: string;
  createdAt: string;
  expiresAt: string;
  revokedAt: string | null;
  current: boolean;
}

export function SessionManager() {
  const router = useRouter();
  const [sessions, setSessions] = useState<Session[]>();
  const [message, setMessage] = useState<string>();
  const [error, setError] = useState<string>();
  const load = useCallback(async () => {
    try {
      setSessions(await apiRequest<Session[]>("/api/v1/auth/sessions"));
    } catch (cause) {
      setError(
        cause instanceof ApiError
          ? cause.message
          : "Sessions could not be loaded.",
      );
    }
  }, []);

  useEffect(() => void Promise.resolve().then(load), [load]);

  async function revoke(session: Session) {
    setError(undefined);
    try {
      await apiRequest<void>(`/api/v1/auth/sessions/${session.id}`, {
        method: "DELETE",
      });
      if (session.current) {
        queryStore.clear();
        router.replace("/sign-in");
        return;
      }
      setMessage("Session revoked successfully.");
      await load();
    } catch (cause) {
      setError(
        cause instanceof ApiError
          ? cause.message
          : "Session revocation failed.",
      );
    }
  }

  if (!sessions && !error) return <Feedback>Loading sessions…</Feedback>;
  return (
    <div className="settings-stack">
      {message && <Feedback tone="success">{message}</Feedback>}
      {error && <Feedback tone="error">{error}</Feedback>}
      <ul className="team-list">
        {sessions?.map((session) => (
          <li key={session.id}>
            <div>
              <strong>{session.current ? "Current session" : "Session"}</strong>
              <span>
                Expires {new Date(session.expiresAt).toLocaleString()}
              </span>
            </div>
            <Button variant="danger" onClick={() => revoke(session)}>
              Revoke
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}
