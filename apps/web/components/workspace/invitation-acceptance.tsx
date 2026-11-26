"use client";

import Link from "next/link";
import { useState } from "react";
import { ApiError, apiRequest } from "../../lib/api-client";
import { Button, Feedback } from "../ui";

export function InvitationAcceptance({ token }: { token: string | undefined }) {
  const [workspaceId, setWorkspaceId] = useState<string>();
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);

  if (!token)
    return (
      <Feedback tone="error">
        The invitation link is missing its token.
      </Feedback>
    );
  if (workspaceId) {
    return (
      <Feedback tone="success">
        Invitation accepted.{" "}
        <Link href={`/workspaces/${workspaceId}`}>Open workspace</Link>
      </Feedback>
    );
  }
  return (
    <div className="auth-form">
      {error && <Feedback tone="error">{error}</Feedback>}
      <Button
        loading={pending}
        onClick={async () => {
          setPending(true);
          setError(undefined);
          try {
            const result = await apiRequest<{ workspaceId: string }>(
              "/api/v1/workspaces/invitations/accept",
              { method: "POST", body: { token } },
            );
            setWorkspaceId(result.workspaceId);
          } catch (cause) {
            setError(
              cause instanceof ApiError
                ? cause.message
                : "Invitation could not be accepted.",
            );
            setPending(false);
          }
        }}
      >
        Accept invitation
      </Button>
    </div>
  );
}
