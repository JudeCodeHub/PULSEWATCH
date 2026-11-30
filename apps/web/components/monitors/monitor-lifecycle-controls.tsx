"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { ApiError, apiRequest } from "../../lib/api-client";
import { Button, Feedback } from "../ui";
import { invalidateMonitorPageCache } from "./monitor-table";

type WorkspaceRole = "OWNER" | "ADMIN" | "MEMBER" | "VIEWER";
interface MonitorLifecycle {
  id: string;
  name: string;
  enabled: boolean;
  version: number;
}

export function MonitorLifecycleControls({
  workspaceId,
  monitorId,
}: {
  workspaceId: string;
  monitorId: string;
}) {
  const router = useRouter();
  const [role, setRole] = useState<WorkspaceRole>();
  const [monitor, setMonitor] = useState<MonitorLifecycle>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string>();
  const [error, setError] = useState<string>();
  const load = useCallback(async () => {
    try {
      const [workspace, current] = await Promise.all([
        apiRequest<{ role: WorkspaceRole }>(
          `/api/v1/workspaces/${workspaceId}`,
        ),
        apiRequest<MonitorLifecycle>(
          `/api/v1/workspaces/${workspaceId}/monitors/${monitorId}`,
        ),
      ]);
      setRole(workspace.role);
      setMonitor(current);
      setError(undefined);
    } catch (cause) {
      setError(
        cause instanceof ApiError
          ? cause.message
          : "Monitor controls could not be loaded.",
      );
    }
  }, [monitorId, workspaceId]);
  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);

  async function changePausedState(paused: boolean) {
    if (!monitor) return;
    const impact = paused
      ? "Pausing stops new scheduled checks, resets confirmation streaks, and creates unknown coverage. Any active incident remains open. Pause this monitor?"
      : "Resuming schedules fresh checks. Previous streaks are not reused and new observations are required before health or incidents change. Resume this monitor?";
    if (!globalThis.confirm(impact)) return;
    try {
      setBusy(true);
      setError(undefined);
      const updated = await apiRequest<MonitorLifecycle>(
        `/api/v1/workspaces/${workspaceId}/monitors/${monitorId}/${paused ? "pause" : "resume"}`,
        {
          method: "POST",
          headers: { "If-Match": `"${monitor.version}"` },
        },
      );
      setMonitor(updated);
      invalidateMonitorPageCache(workspaceId);
      setMessage(
        paused
          ? "Monitor paused."
          : "Monitor resumed; waiting for fresh observations.",
      );
    } catch (cause) {
      setError(
        cause instanceof ApiError
          ? cause.message
          : "Monitor state could not be changed.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function deleteMonitor() {
    if (!monitor) return;
    const confirmation = globalThis.prompt(
      `Deleting disables execution immediately and removes the monitor from active lists and public mappings. Historical incident and audit records follow retention policy. Type “${monitor.name}” to delete.`,
    );
    if (confirmation !== monitor.name) {
      if (confirmation !== null)
        setError("Monitor name did not match. Nothing was deleted.");
      return;
    }
    try {
      setBusy(true);
      setError(undefined);
      await apiRequest<void>(
        `/api/v1/workspaces/${workspaceId}/monitors/${monitorId}`,
        {
          method: "DELETE",
          headers: { "If-Match": `"${monitor.version}"` },
        },
      );
      invalidateMonitorPageCache(workspaceId);
      router.replace(`/workspaces/${workspaceId}/monitors`);
      router.refresh();
    } catch (cause) {
      setError(
        cause instanceof ApiError
          ? cause.message
          : "Monitor could not be deleted.",
      );
      setBusy(false);
    }
  }

  if (!role && !error) return <Feedback>Loading monitor controls…</Feedback>;
  if (role === "VIEWER")
    return (
      <Feedback>
        Viewer access is read-only. Ask an owner, admin, or member to change
        this monitor.
      </Feedback>
    );
  if (!monitor) return <Feedback tone="error">{error}</Feedback>;
  return (
    <section className="monitor-lifecycle" aria-labelledby="monitor-actions">
      <h2 id="monitor-actions">Monitor actions</h2>
      <p>
        {monitor.enabled
          ? "Pause scheduled execution without resolving active incidents."
          : "Resume with new checks and fresh confirmation streaks."}
      </p>
      {message && <Feedback tone="success">{message}</Feedback>}
      {error && <Feedback tone="error">{error}</Feedback>}
      <div>
        <Button
          disabled={busy}
          onClick={() => changePausedState(monitor.enabled)}
        >
          {monitor.enabled ? "Pause monitor" : "Resume monitor"}
        </Button>
        <Button variant="danger" disabled={busy} onClick={deleteMonitor}>
          Delete monitor
        </Button>
      </div>
    </section>
  );
}
