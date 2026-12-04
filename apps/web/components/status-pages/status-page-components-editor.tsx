"use client";

import { useState, type FormEvent } from "react";
import { ApiError, apiRequest } from "../../lib/api-client";
import { Button, Feedback, Field } from "../ui";

const MAX_COMPONENTS = 50;

interface Monitor {
  id: string;
  name: string;
}

interface StatusPageComponent {
  id: string;
  monitorId: string;
  publicName: string;
  position: number;
}

interface StatusPage {
  id: string;
  version: number;
  components: StatusPageComponent[];
}

interface Row {
  monitorId: string;
  publicName: string;
}

function errorMessage(cause: unknown, fallback: string) {
  return cause instanceof ApiError || cause instanceof Error
    ? cause.message
    : fallback;
}

export function StatusPageComponentsEditor({
  workspaceId,
  page,
  monitors,
  onSaved,
}: {
  workspaceId: string;
  page: StatusPage;
  monitors: Monitor[];
  onSaved: () => void | Promise<void>;
}) {
  const [rows, setRows] = useState<Row[]>(
    [...page.components]
      .sort((left, right) => left.position - right.position)
      .map((component) => ({
        monitorId: component.monitorId,
        publicName: component.publicName,
      })),
  );
  const [newMonitorId, setNewMonitorId] = useState("");
  const [newPublicName, setNewPublicName] = useState("");
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);

  const base =
    `/api/v1/workspaces/${workspaceId}/status-pages/${page.id}/components` as const;
  const availableMonitors = monitors.filter(
    (monitor) => !rows.some((row) => row.monitorId === monitor.id),
  );

  function addRow(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!newMonitorId) {
      setError("Select a monitor to add.");
      return;
    }
    const publicName = newPublicName.trim();
    if (!publicName) {
      setError("Enter a public name for the component.");
      return;
    }
    if (rows.length >= MAX_COMPONENTS) {
      setError(`A status page can have at most ${MAX_COMPONENTS} components.`);
      return;
    }
    setRows((current) => [...current, { monitorId: newMonitorId, publicName }]);
    setNewMonitorId("");
    setNewPublicName("");
    setError(undefined);
  }

  function removeRow(index: number) {
    setRows((current) => current.filter((_, position) => position !== index));
  }

  function swap(current: Row[], left: number, right: number): Row[] {
    const next = [...current];
    const leftRow = next[left];
    const rightRow = next[right];
    if (!leftRow || !rightRow) return current;
    next[left] = rightRow;
    next[right] = leftRow;
    return next;
  }

  function moveUp(index: number) {
    if (index === 0) return;
    setRows((current) => swap(current, index - 1, index));
  }

  function moveDown(index: number) {
    setRows((current) => {
      if (index >= current.length - 1) return current;
      return swap(current, index, index + 1);
    });
  }

  function renamePublicName(index: number, value: string) {
    setRows((current) =>
      current.map((row, position) =>
        position === index ? { ...row, publicName: value } : row,
      ),
    );
  }

  async function save() {
    for (const row of rows) {
      if (!row.publicName.trim() || row.publicName.length > 100) {
        setError(
          "Every component needs a public name between 1 and 100 characters.",
        );
        return;
      }
    }
    try {
      setSaving(true);
      setError(undefined);
      await apiRequest(base, {
        method: "PUT",
        headers: { "If-Match": `"${page.version}"` },
        body: {
          components: rows.map((row) => ({
            monitorId: row.monitorId,
            publicName: row.publicName.trim(),
          })),
        },
      });
      await onSaved();
    } catch (cause) {
      setError(errorMessage(cause, "Components could not be saved."));
    } finally {
      setSaving(false);
    }
  }

  function monitorName(monitorId: string): string {
    return (
      monitors.find((monitor) => monitor.id === monitorId)?.name ??
      "Unknown monitor"
    );
  }

  return (
    <div className="status-page-components">
      {error && <Feedback tone="error">{error}</Feedback>}

      {!rows.length ? (
        <Feedback>No components selected yet.</Feedback>
      ) : (
        <ol className="status-page-component-list">
          {rows.map((row, index) => (
            <li key={row.monitorId} className="status-page-component-row">
              <span className="status-page-component-monitor">
                {monitorName(row.monitorId)}
              </span>
              <Field
                label="Public name"
                maxLength={100}
                value={row.publicName}
                onChange={(event) =>
                  renamePublicName(index, event.target.value)
                }
              />
              <div className="status-page-component-actions">
                <Button
                  type="button"
                  variant="secondary"
                  disabled={index === 0}
                  aria-label={`Move ${row.publicName || monitorName(row.monitorId)} up`}
                  onClick={() => moveUp(index)}
                >
                  Move up
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={index === rows.length - 1}
                  aria-label={`Move ${row.publicName || monitorName(row.monitorId)} down`}
                  onClick={() => moveDown(index)}
                >
                  Move down
                </Button>
                <Button
                  type="button"
                  variant="danger"
                  onClick={() => removeRow(index)}
                >
                  Remove
                </Button>
              </div>
            </li>
          ))}
        </ol>
      )}

      <form className="status-page-component-add" onSubmit={addRow}>
        <label>
          Monitor
          <select
            value={newMonitorId}
            onChange={(event) => setNewMonitorId(event.target.value)}
          >
            <option value="">Select a monitor…</option>
            {availableMonitors.map((monitor) => (
              <option key={monitor.id} value={monitor.id}>
                {monitor.name}
              </option>
            ))}
          </select>
        </label>
        <Field
          label="Public name"
          maxLength={100}
          value={newPublicName}
          onChange={(event) => setNewPublicName(event.target.value)}
          hint="Shown to visitors instead of the monitor's real name."
        />
        <Button
          type="submit"
          variant="secondary"
          disabled={!availableMonitors.length}
        >
          Add component
        </Button>
      </form>

      <Button loading={saving} onClick={save}>
        Save components
      </Button>
    </div>
  );
}
