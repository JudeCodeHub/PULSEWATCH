"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ApiError, apiRequest } from "../../lib/api-client";
import { Button, Feedback, Field } from "../ui";
import type { WorkspaceRole } from "../app-shell";

interface Member {
  userId: string;
  role: WorkspaceRole;
  createdAt: string;
  user: { normalizedEmail: string };
}

interface Invitation {
  id: string;
  email: string;
  role: "ADMIN" | "MEMBER" | "VIEWER";
  expiresAt: string;
  lastSentAt: string;
}

export function MembershipManager({ workspaceId }: { workspaceId: string }) {
  const [role, setRole] = useState<WorkspaceRole>();
  const [members, setMembers] = useState<Member[]>();
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [feedback, setFeedback] = useState<string>();
  const [error, setError] = useState<string>();

  const load = useCallback(async () => {
    try {
      const workspace = await apiRequest<{ role: WorkspaceRole }>(
        `/api/v1/workspaces/${workspaceId}`,
      );
      const memberList = await apiRequest<Member[]>(
        `/api/v1/workspaces/${workspaceId}/members`,
      );
      setRole(workspace.role);
      setMembers(memberList);
      if (workspace.role === "OWNER" || workspace.role === "ADMIN") {
        setInvitations(
          await apiRequest<Invitation[]>(
            `/api/v1/workspaces/${workspaceId}/invitations`,
          ),
        );
      }
    } catch (cause) {
      setError(
        cause instanceof ApiError
          ? cause.message
          : "Team data could not be loaded.",
      );
    }
  }, [workspaceId]);

  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);

  async function invite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(undefined);
    const data = new FormData(event.currentTarget);
    try {
      const invitation = await apiRequest<{ token: string }>(
        `/api/v1/workspaces/${workspaceId}/invitations`,
        {
          method: "POST",
          body: { email: data.get("email"), role: data.get("role") },
        },
      );
      setFeedback(
        `${window.location.origin}/invitations/accept?token=${invitation.token}`,
      );
      event.currentTarget.reset();
      await load();
    } catch (cause) {
      setError(
        cause instanceof ApiError ? cause.message : "Invitation failed.",
      );
    }
  }

  async function action(
    path: string,
    method: "POST" | "PATCH" | "DELETE",
    body?: unknown,
  ) {
    setError(undefined);
    try {
      await apiRequest(`/api/v1/workspaces/${workspaceId}/${path}`, {
        method,
        body,
      });
      setFeedback("Team changes saved.");
      await load();
    } catch (cause) {
      setError(
        cause instanceof ApiError ? cause.message : "The change failed.",
      );
    }
  }

  async function resend(invitationId: string) {
    setError(undefined);
    try {
      const invitation = await apiRequest<{ token: string }>(
        `/api/v1/workspaces/${workspaceId}/invitations/${invitationId}/resend`,
        { method: "POST" },
      );
      setFeedback(
        `${window.location.origin}/invitations/accept?token=${invitation.token}`,
      );
      await load();
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : "Resend failed.");
    }
  }

  if (!members && !error) return <Feedback>Loading team…</Feedback>;
  const canManage = role === "OWNER" || role === "ADMIN";

  return (
    <div className="team-page">
      {error && <Feedback tone="error">{error}</Feedback>}
      {feedback && <Feedback tone="success">{feedback}</Feedback>}
      <section aria-labelledby="members-heading">
        <h2 id="members-heading">Members</h2>
        <ul className="team-list">
          {members?.map((member) => {
            const adminCanManage =
              role === "ADMIN" && !["OWNER", "ADMIN"].includes(member.role);
            const ownerCanManage = role === "OWNER" && member.role !== "OWNER";
            const manageable = adminCanManage || ownerCanManage;
            return (
              <li key={member.userId}>
                <div>
                  <strong>{member.user.normalizedEmail}</strong>
                  <span>{member.role.toLowerCase()}</span>
                </div>
                {manageable && (
                  <div className="team-actions">
                    <label
                      className="sr-only"
                      htmlFor={`role-${member.userId}`}
                    >
                      Role
                    </label>
                    <select
                      id={`role-${member.userId}`}
                      value={member.role}
                      onChange={(event) =>
                        action(`members/${member.userId}`, "PATCH", {
                          role: event.currentTarget.value,
                        })
                      }
                    >
                      {role === "OWNER" && <option value="ADMIN">Admin</option>}
                      <option value="MEMBER">Member</option>
                      <option value="VIEWER">Viewer</option>
                    </select>
                    <Button
                      variant="danger"
                      onClick={() =>
                        action(`members/${member.userId}`, "DELETE")
                      }
                    >
                      Remove
                    </Button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </section>
      {canManage && (
        <section aria-labelledby="invite-heading">
          <h2 id="invite-heading">Invite member</h2>
          <form className="invite-form" onSubmit={invite}>
            <Field label="Email address" name="email" type="email" required />
            <label htmlFor="invite-role">Role</label>
            <select id="invite-role" name="role" defaultValue="MEMBER">
              {role === "OWNER" && <option value="ADMIN">Admin</option>}
              <option value="MEMBER">Member</option>
              <option value="VIEWER">Viewer</option>
            </select>
            <Button type="submit">Create invitation</Button>
          </form>
          <ul className="team-list">
            {invitations.map((invitation) => (
              <li key={invitation.id}>
                <div>
                  <strong>{invitation.email}</strong>
                  <span>{invitation.role.toLowerCase()}</span>
                </div>
                <div className="team-actions">
                  <Button
                    variant="secondary"
                    onClick={() => resend(invitation.id)}
                  >
                    Resend
                  </Button>
                  <Button
                    variant="danger"
                    onClick={() =>
                      action(`invitations/${invitation.id}`, "DELETE")
                    }
                  >
                    Revoke
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
