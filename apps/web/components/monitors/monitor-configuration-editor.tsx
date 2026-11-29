"use client";

import { useEffect, useState, type FormEvent } from "react";
import { ApiError, apiRequest } from "../../lib/api-client";
import { Button, Feedback, Field } from "../ui";

interface MonitorDetail {
  id: string;
  name: string;
  url: string;
  method: "GET" | "HEAD";
  intervalSeconds: 60 | 300 | 900;
  timeoutMs: number;
  assertions: { acceptedStatusRanges: Array<{ from: number; to: number }> };
  maxLatencyMs: number | null;
  failureThreshold: number;
  recoveryThreshold: number;
  tags: string[];
  enabled: boolean;
  version: number;
  hasCustomHeaders: boolean;
}

function parseRanges(value: string) {
  return value.split(",").map((part) => {
    const match = /^\s*(\d{3})(?:\s*-\s*(\d{3}))?\s*$/u.exec(part);
    if (!match) throw new Error("Use status ranges like 200-299, 301.");
    const from = Number(match[1]);
    const to = Number(match[2] ?? match[1]);
    if (from < 100 || to > 599 || from > to)
      throw new Error("Status ranges must be ordered between 100 and 599.");
    return { from, to };
  });
}

export function MonitorConfigurationEditor({
  workspaceId,
  monitorId,
}: {
  workspaceId: string;
  monitorId: string;
}) {
  const [monitor, setMonitor] = useState<MonitorDetail>();
  const [headerMode, setHeaderMode] = useState<
    "preserve" | "replace" | "remove"
  >("preserve");
  const [headerName, setHeaderName] = useState("");
  const [headerValue, setHeaderValue] = useState("");
  const [error, setError] = useState<string>();
  const [message, setMessage] = useState<string>();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    apiRequest<MonitorDetail>(
      `/api/v1/workspaces/${workspaceId}/monitors/${monitorId}`,
    )
      .then(setMonitor)
      .catch((cause) =>
        setError(
          cause instanceof ApiError
            ? cause.message
            : "Monitor configuration could not be loaded.",
        ),
      );
  }, [monitorId, workspaceId]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!monitor) return;
    const data = new FormData(event.currentTarget);
    try {
      setBusy(true);
      setError(undefined);
      setMessage(undefined);
      if (headerMode === "replace" && (!headerName.trim() || !headerValue))
        throw new Error(
          "Enter both a header name and secret value to replace headers.",
        );
      const body: Record<string, unknown> = {
        name: String(data.get("name")),
        url: String(data.get("url")),
        method: String(data.get("method")),
        intervalSeconds: Number(data.get("intervalSeconds")),
        timeoutMs: Number(data.get("timeoutMs")),
        assertions: {
          acceptedStatusRanges: parseRanges(String(data.get("statuses"))),
        },
        maxLatencyMs: data.get("maxLatencyMs")
          ? Number(data.get("maxLatencyMs"))
          : null,
        failureThreshold: Number(data.get("failureThreshold")),
        recoveryThreshold: Number(data.get("recoveryThreshold")),
        tags: String(data.get("tags"))
          .split(",")
          .map((tag) => tag.trim())
          .filter(Boolean),
        enabled: data.get("enabled") === "on",
      };
      if (headerMode === "replace")
        body.headers = { [headerName.trim()]: headerValue };
      if (headerMode === "remove") body.headers = null;
      const updated = await apiRequest<MonitorDetail>(
        `/api/v1/workspaces/${workspaceId}/monitors/${monitorId}`,
        {
          method: "PATCH",
          headers: { "If-Match": `"${monitor.version}"` },
          body,
        },
      );
      setMonitor(updated);
      setHeaderMode("preserve");
      setHeaderName("");
      setHeaderValue("");
      setMessage("Monitor configuration updated.");
    } catch (cause) {
      setError(
        cause instanceof ApiError && cause.status === 409
          ? "This monitor changed elsewhere. Your edits are still here; reload when you are ready to compare them."
          : cause instanceof Error
            ? cause.message
            : "Monitor configuration could not be updated.",
      );
    } finally {
      setBusy(false);
    }
  }

  if (!monitor && !error)
    return <Feedback>Loading monitor configuration…</Feedback>;
  if (!monitor) return <Feedback tone="error">{error}</Feedback>;
  const statuses = monitor.assertions.acceptedStatusRanges
    .map(({ from, to }) => (from === to ? String(from) : `${from}-${to}`))
    .join(", ");
  return (
    <form className="monitor-form" onSubmit={save}>
      {message && <Feedback tone="success">{message}</Feedback>}
      {error && <Feedback tone="error">{error}</Feedback>}
      <section className="monitor-form__section">
        <h2>Request configuration</h2>
        <Field
          name="name"
          label="Monitor name"
          defaultValue={monitor.name}
          maxLength={100}
          required
        />
        <Field
          name="url"
          label="HTTPS endpoint URL"
          type="url"
          pattern="https://.*"
          defaultValue={monitor.url}
          required
        />
        <label>
          Method
          <select name="method" defaultValue={monitor.method}>
            <option>GET</option>
            <option>HEAD</option>
          </select>
        </label>
        <label>
          Check interval
          <select name="intervalSeconds" defaultValue={monitor.intervalSeconds}>
            <option value="60">1 minute</option>
            <option value="300">5 minutes</option>
            <option value="900">15 minutes</option>
          </select>
        </label>
        <Field
          name="timeoutMs"
          label="Timeout (milliseconds)"
          type="number"
          min={1000}
          max={15000}
          defaultValue={monitor.timeoutMs}
          required
        />
        <Field
          name="statuses"
          label="Accepted status ranges"
          defaultValue={statuses}
          required
        />
        <Field
          name="maxLatencyMs"
          label="Maximum latency (optional milliseconds)"
          type="number"
          min={1}
          defaultValue={monitor.maxLatencyMs ?? ""}
        />
        <Field
          name="failureThreshold"
          label="Failures before incident"
          type="number"
          min={2}
          max={5}
          defaultValue={monitor.failureThreshold}
          required
        />
        <Field
          name="recoveryThreshold"
          label="Successes before recovery"
          type="number"
          min={1}
          max={3}
          defaultValue={monitor.recoveryThreshold}
          required
        />
        <Field
          name="tags"
          label="Tags"
          defaultValue={monitor.tags.join(", ")}
        />
        <label className="monitor-form__checkbox">
          <input
            name="enabled"
            type="checkbox"
            defaultChecked={monitor.enabled}
          />{" "}
          Scheduled checks enabled
        </label>
      </section>
      <section className="monitor-form__section">
        <h2>Secret request headers</h2>
        <p>
          {monitor.hasCustomHeaders
            ? "This monitor has encrypted headers. Their values cannot be displayed."
            : "This monitor has no custom headers."}
        </p>
        <label>
          Header action
          <select
            value={headerMode}
            onChange={(event) =>
              setHeaderMode(event.target.value as typeof headerMode)
            }
          >
            <option value="preserve">Keep existing headers unchanged</option>
            <option value="replace">Replace all headers</option>
            <option value="remove">Remove all headers</option>
          </select>
        </label>
        {headerMode === "replace" && (
          <div className="monitor-header-row">
            <Field
              label="New header name"
              value={headerName}
              onChange={(event) => setHeaderName(event.target.value)}
            />
            <Field
              label="New secret value"
              type="password"
              autoComplete="new-password"
              value={headerValue}
              onChange={(event) => setHeaderValue(event.target.value)}
            />
          </div>
        )}
        <p>
          Keeping headers omits the secret field from the request. Replace and
          remove are explicit and cannot reveal the previous values.
        </p>
      </section>
      <Button type="submit" loading={busy}>
        Save configuration
      </Button>
    </form>
  );
}
