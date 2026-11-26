"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ApiError, apiRequest } from "../../lib/api-client";
import { queryStore } from "../../lib/query-store";
import { Button, Feedback, Field } from "../ui";
import type { WorkspaceRole } from "../app-shell";

interface Member {
  userId: string;
  role: WorkspaceRole;
  user: { normalizedEmail: string };
}

export function SensitiveSettings({ workspaceId }: { workspaceId: string }) {
  const router = useRouter();
  const [workspace, setWorkspace] = useState<{
    name: string;
    role: WorkspaceRole;
  }>();
  const [members, setMembers] = useState<Member[]>([]);
  const [reauthenticated, setReauthenticated] = useState(false);
  const [message, setMessage] = useState<string>();
  const [error, setError] = useState<string>();

  const load = useCallback(async () => {
    try {
      const details = await apiRequest<{ name: string; role: WorkspaceRole }>(
        `/api/v1/workspaces/${workspaceId}`,
      );
      setWorkspace(details);
      if (details.role === "OWNER") {
        setMembers(
          await apiRequest<Member[]>(
            `/api/v1/workspaces/${workspaceId}/members`,
          ),
        );
      }
    } catch (cause) {
      setError(
        cause instanceof ApiError
          ? cause.message
          : "Settings could not be loaded.",
      );
    }
  }, [workspaceId]);

  useEffect(() => void Promise.resolve().then(load), [load]);

  async function reauthenticate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    try {
      await apiRequest<void>("/api/v1/auth/reauthenticate", {
        method: "POST",
        body: { password: data.get("password") },
      });
      setReauthenticated(true);
      setMessage("Identity confirmed for sensitive actions.");
      setError(undefined);
      event.currentTarget.reset();
    } catch (cause) {
      setError(
        cause instanceof ApiError ? cause.message : "Reauthentication failed.",
      );
    }
  }

  async function transfer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    try {
      await apiRequest<void>(`/api/v1/workspaces/${workspaceId}/ownership`, {
        method: "PATCH",
        body: { userId: data.get("userId") },
      });
      queryStore.clear(["workspace", workspaceId]);
      setMessage("Workspace ownership transferred. Your role is now admin.");
      setReauthenticated(false);
      await load();
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : "Transfer failed.");
    }
  }

  async function removeWorkspace(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    try {
      await apiRequest<void>(`/api/v1/workspaces/${workspaceId}`, {
        method: "DELETE",
        body: { confirmationName: data.get("confirmationName") },
      });
      queryStore.clear(["workspace", workspaceId]);
      router.replace("/workspaces");
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : "Deletion failed.");
    }
  }

  if (!workspace && !error) return <Feedback>Loading settings…</Feedback>;
  if (workspace?.role !== "OWNER") {
    return (
      <Feedback>
        Only the workspace owner can access sensitive settings.
      </Feedback>
    );
  }
  const transferTargets = members.filter((member) => member.role !== "OWNER");
  return (
    <div className="settings-stack">
      {message && <Feedback tone="success">{message}</Feedback>}
      {error && <Feedback tone="error">{error}</Feedback>}
      <section aria-labelledby="reauth-heading">
        <h2 id="reauth-heading">Confirm your identity</h2>
        <form className="auth-form" onSubmit={reauthenticate}>
          <Field
            label="Current password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
          />
          <Button type="submit">Reauthenticate</Button>
        </form>
      </section>
      <section aria-labelledby="transfer-heading">
        <h2 id="transfer-heading">Transfer ownership</h2>
        <form className="auth-form" onSubmit={transfer}>
          <label htmlFor="next-owner">New owner</label>
          <select
            id="next-owner"
            name="userId"
            required
            disabled={!reauthenticated}
          >
            {transferTargets.map((member) => (
              <option key={member.userId} value={member.userId}>
                {member.user.normalizedEmail}
              </option>
            ))}
          </select>
          <Button
            type="submit"
            disabled={!reauthenticated || transferTargets.length === 0}
          >
            Transfer ownership
          </Button>
        </form>
      </section>
      <section aria-labelledby="delete-heading">
        <h2 id="delete-heading">Delete workspace</h2>
        <p>
          Type <strong>{workspace.name}</strong> exactly. Access is blocked
          immediately.
        </p>
        <form className="auth-form" onSubmit={removeWorkspace}>
          <Field label="Workspace name" name="confirmationName" required />
          <Button type="submit" variant="danger" disabled={!reauthenticated}>
            Delete workspace
          </Button>
        </form>
      </section>
    </div>
  );
}
