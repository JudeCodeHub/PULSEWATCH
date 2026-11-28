"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from "react";
import { ApiError, apiRequest } from "../../lib/api-client";
import { Button, Feedback, Field } from "../ui";
import type { WorkspaceRole } from "../app-shell";

interface Monitor {
  id: string;
  name: string;
}

interface MaintenanceWindow {
  id: string;
  title: string;
  description: string;
  startsAt: string;
  endsAt: string;
  cancelledAt: string | null;
  version: number;
  monitors: Monitor[];
}

interface WorkspaceDetails {
  timezone: string;
  role: WorkspaceRole;
}

function partsInZone(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  return Object.fromEntries(parts.map(({ type, value }) => [type, value]));
}

function utcToLocalInput(iso: string, timeZone: string) {
  const parts = partsInZone(new Date(iso), timeZone);
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

function localInputToUtc(value: string, timeZone: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/u.exec(value);
  if (!match) throw new Error("Enter a complete date and time.");
  const [, year, month, day, hour, minute] = match;
  const desired = Date.UTC(
    Number(year),
    Number(month) - 1,
    Number(day),
    Number(hour),
    Number(minute),
  );
  let instant = desired;
  for (let iteration = 0; iteration < 3; iteration += 1) {
    const current = partsInZone(new Date(instant), timeZone);
    const represented = Date.UTC(
      Number(current.year),
      Number(current.month) - 1,
      Number(current.day),
      Number(current.hour),
      Number(current.minute),
    );
    instant += desired - represented;
  }
  const result = new Date(instant);
  if (utcToLocalInput(result.toISOString(), timeZone) !== value) {
    throw new Error(
      "That local time does not exist in the workspace timezone.",
    );
  }
  return result.toISOString();
}

function displayInstant(value: string, timeZone: string) {
  return new Intl.DateTimeFormat(undefined, {
    timeZone,
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

export function MaintenanceManager({ workspaceId }: { workspaceId: string }) {
  const [workspace, setWorkspace] = useState<WorkspaceDetails>();
  const [monitors, setMonitors] = useState<Monitor[]>([]);
  const [windows, setWindows] = useState<MaintenanceWindow[]>([]);
  const [editing, setEditing] = useState<MaintenanceWindow>();
  const [draftRange, setDraftRange] = useState({ start: "", end: "" });
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [message, setMessage] = useState<string>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [workspaceDetails, monitorPage, maintenancePage] =
        await Promise.all([
          apiRequest<WorkspaceDetails>(`/api/v1/workspaces/${workspaceId}`),
          apiRequest<{ items: Monitor[] }>(
            `/api/v1/workspaces/${workspaceId}/monitors?limit=100`,
          ),
          apiRequest<{ items: MaintenanceWindow[] }>(
            `/api/v1/workspaces/${workspaceId}/maintenance-windows?limit=100`,
          ),
        ]);
      setWorkspace(workspaceDetails);
      setMonitors(monitorPage.items);
      setWindows(maintenancePage.items);
      setError(undefined);
    } catch (cause) {
      setError(
        cause instanceof ApiError
          ? cause.message
          : "Maintenance could not be loaded.",
      );
    }
  }, [workspaceId]);

  useEffect(() => void Promise.resolve().then(load), [load]);

  const overlaps = useMemo(() => {
    if (
      !workspace ||
      !draftRange.start ||
      !draftRange.end ||
      !selectedIds.length
    )
      return [];
    try {
      const start = Date.parse(
        localInputToUtc(draftRange.start, workspace.timezone),
      );
      const end = Date.parse(
        localInputToUtc(draftRange.end, workspace.timezone),
      );
      return windows.filter(
        (window) =>
          !window.cancelledAt &&
          window.id !== editing?.id &&
          Date.parse(window.startsAt) < end &&
          Date.parse(window.endsAt) > start &&
          window.monitors.some(({ id }) => selectedIds.includes(id)),
      );
    } catch {
      return [];
    }
  }, [draftRange, editing?.id, selectedIds, windows, workspace]);

  function beginEdit(window: MaintenanceWindow) {
    if (!workspace) return;
    setEditing(window);
    setDraftRange({
      start: utcToLocalInput(window.startsAt, workspace.timezone),
      end: utcToLocalInput(window.endsAt, workspace.timezone),
    });
    setSelectedIds(window.monitors.map(({ id }) => id));
    setMessage(undefined);
    setError(undefined);
  }

  function clearForm() {
    setEditing(undefined);
    setDraftRange({ start: "", end: "" });
    setSelectedIds([]);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!workspace) return;
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    try {
      const startsAt = localInputToUtc(
        String(form.get("startsAt")),
        workspace.timezone,
      );
      const endsAt = localInputToUtc(
        String(form.get("endsAt")),
        workspace.timezone,
      );
      if (Date.parse(endsAt) <= Date.parse(startsAt))
        throw new Error("End time must be after start time.");
      if (!selectedIds.length) throw new Error("Select at least one monitor.");
      setBusy(true);
      setError(undefined);
      const body = {
        title: String(form.get("title")),
        description: String(form.get("description")),
        startsAt,
        endsAt,
        monitorIds: selectedIds,
      };
      await apiRequest(
        editing
          ? `/api/v1/workspaces/${workspaceId}/maintenance-windows/${editing.id}`
          : `/api/v1/workspaces/${workspaceId}/maintenance-windows`,
        {
          method: editing ? "PATCH" : "POST",
          ...(editing
            ? { headers: { "If-Match": `"${editing.version}"` } }
            : {}),
          body,
        },
      );
      setMessage(
        editing ? "Maintenance window updated." : "Maintenance window created.",
      );
      clearForm();
      formElement.reset();
      await load();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Maintenance could not be saved.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function cancel(window: MaintenanceWindow) {
    if (!globalThis.confirm(`Cancel “${window.title}”?`)) return;
    try {
      setBusy(true);
      await apiRequest(
        `/api/v1/workspaces/${workspaceId}/maintenance-windows/${window.id}/cancel`,
        { method: "POST", headers: { "If-Match": `"${window.version}"` } },
      );
      setMessage("Maintenance window cancelled.");
      if (editing?.id === window.id) clearForm();
      await load();
    } catch (cause) {
      setError(
        cause instanceof ApiError ? cause.message : "Cancellation failed.",
      );
    } finally {
      setBusy(false);
    }
  }

  if (!workspace && !error) return <Feedback>Loading maintenance…</Feedback>;
  const canManage = workspace?.role === "OWNER" || workspace?.role === "ADMIN";
  return (
    <div className="maintenance-layout">
      {message && <Feedback tone="success">{message}</Feedback>}
      {error && <Feedback tone="error">{error}</Feedback>}
      {canManage && workspace && (
        <section
          className="maintenance-card"
          aria-labelledby="maintenance-form-heading"
        >
          <h2 id="maintenance-form-heading">
            {editing ? "Edit window" : "Schedule maintenance"}
          </h2>
          <p>
            Times use <strong>{workspace.timezone}</strong> and are submitted as
            UTC instants.
          </p>
          <form className="maintenance-form" onSubmit={save}>
            <Field
              label="Title"
              name="title"
              maxLength={100}
              required
              defaultValue={editing?.title ?? ""}
              key={`title-${editing?.id ?? "new"}`}
            />
            <label>
              Public-safe description
              <textarea
                name="description"
                maxLength={2000}
                defaultValue={editing?.description ?? ""}
                key={`description-${editing?.id ?? "new"}`}
              />
            </label>
            <Field
              label={`Starts (${workspace.timezone})`}
              name="startsAt"
              type="datetime-local"
              required
              value={draftRange.start}
              onChange={(event) =>
                setDraftRange((value) => ({
                  ...value,
                  start: event.target.value,
                }))
              }
            />
            <Field
              label={`Ends (${workspace.timezone})`}
              name="endsAt"
              type="datetime-local"
              required
              value={draftRange.end}
              onChange={(event) =>
                setDraftRange((value) => ({
                  ...value,
                  end: event.target.value,
                }))
              }
            />
            <fieldset>
              <legend>Monitors</legend>
              <div className="maintenance-monitor-grid">
                {monitors.map((monitor) => (
                  <label key={monitor.id}>
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(monitor.id)}
                      onChange={(event) =>
                        setSelectedIds((ids) =>
                          event.target.checked
                            ? [...ids, monitor.id]
                            : ids.filter((id) => id !== monitor.id),
                        )
                      }
                    />
                    {monitor.name}
                  </label>
                ))}
              </div>
            </fieldset>
            {overlaps.length > 0 && (
              <Feedback>
                Overlaps {overlaps.length} existing window
                {overlaps.length === 1 ? "" : "s"}:{" "}
                {overlaps.map(({ title }) => title).join(", ")}. Overlaps form
                one suppression period.
              </Feedback>
            )}
            <div className="maintenance-actions">
              <Button type="submit" loading={busy}>
                {editing ? "Save changes" : "Create window"}
              </Button>
              {editing && (
                <Button variant="secondary" onClick={clearForm}>
                  Stop editing
                </Button>
              )}
            </div>
          </form>
        </section>
      )}
      <section aria-labelledby="maintenance-history-heading">
        <h2 id="maintenance-history-heading">History</h2>
        {!windows.length ? (
          <Feedback>No maintenance windows scheduled.</Feedback>
        ) : (
          <ul className="maintenance-list">
            {windows.map((window) => (
              <li
                key={window.id}
                className={window.cancelledAt ? "is-cancelled" : ""}
              >
                <div>
                  <strong>{window.title}</strong>
                  <span>{window.cancelledAt ? "Cancelled" : "Scheduled"}</span>
                </div>
                <p>{window.description || "No public description."}</p>
                <p>
                  {workspace &&
                    displayInstant(window.startsAt, workspace.timezone)}{" "}
                  –{" "}
                  {workspace &&
                    displayInstant(window.endsAt, workspace.timezone)}{" "}
                  ({workspace?.timezone})
                </p>
                <p>{window.monitors.map(({ name }) => name).join(", ")}</p>
                {canManage && !window.cancelledAt && (
                  <div className="maintenance-actions">
                    <Button
                      variant="secondary"
                      onClick={() => beginEdit(window)}
                    >
                      Edit
                    </Button>
                    <Button
                      variant="danger"
                      disabled={busy}
                      onClick={() => cancel(window)}
                    >
                      Cancel
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
