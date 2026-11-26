"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { ApiError, apiRequest } from "../../lib/api-client";
import { queryStore } from "../../lib/query-store";
import type { ActiveWorkspace } from "../app-shell";
import { Button, Feedback, Field } from "../ui";

type Workspace = ActiveWorkspace & { timezone: string; createdAt: string };

export function WorkspaceOnboarding() {
  const router = useRouter();
  const [workspaces, setWorkspaces] = useState<Workspace[]>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(() => {
    const controller = new AbortController();
    apiRequest<Workspace[]>("/api/v1/workspaces", {
      signal: controller.signal,
    })
      .then(setWorkspaces)
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        if (cause instanceof ApiError && cause.status === 401) {
          router.replace("/sign-in?next=/workspaces");
          return;
        }
        setError("Workspaces could not be loaded.");
      });
    return () => controller.abort();
  }, [router]);

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(undefined);
    const data = new FormData(event.currentTarget);
    try {
      const workspace = await apiRequest<Workspace>("/api/v1/workspaces", {
        method: "POST",
        body: {
          name: data.get("name"),
          timezone: data.get("timezone"),
        },
      });
      queryStore.clear();
      router.push(`/workspaces/${workspace.id}`);
    } catch (cause) {
      setError(
        cause instanceof ApiError
          ? cause.message
          : "Workspace could not be created.",
      );
      setPending(false);
    }
  }

  if (!workspaces && !error) return <Feedback>Loading workspaces…</Feedback>;

  return (
    <div className="workspace-onboarding">
      {error && <Feedback tone="error">{error}</Feedback>}
      {workspaces && workspaces.length > 0 && (
        <section aria-labelledby="your-workspaces">
          <h2 id="your-workspaces">Your workspaces</h2>
          <ul className="workspace-list">
            {workspaces.map((workspace) => (
              <li key={workspace.id}>
                <Link href={`/workspaces/${workspace.id}`}>
                  {workspace.name}
                </Link>
                <span>{workspace.role.toLowerCase()}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section aria-labelledby="create-workspace">
        <h2 id="create-workspace">
          {workspaces?.length
            ? "Create another workspace"
            : "Create your workspace"}
        </h2>
        <form className="auth-form" onSubmit={create}>
          <Field label="Workspace name" name="name" required maxLength={100} />
          <Field
            label="Display timezone"
            name="timezone"
            defaultValue="UTC"
            required
            maxLength={64}
          />
          <Button type="submit" loading={pending}>
            Create workspace
          </Button>
        </form>
      </section>
    </div>
  );
}
