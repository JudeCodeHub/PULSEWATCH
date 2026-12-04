"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { ApiError, apiRequest } from "../../lib/api-client";
import { Button, Feedback, Field } from "../ui";
import { invalidateMonitorPageCache } from "./monitor-table";

interface HeaderDraft {
  id: string;
  name: string;
  value: string;
}
interface TestResult {
  outcome: string;
  statusCode: number | null;
  durationMs: number | null;
  safeErrorCode: string | null;
  testedAt: string;
}

function parseRanges(value: string) {
  const ranges = value.split(",").map((part) => {
    const match = /^\s*(\d{3})(?:\s*-\s*(\d{3}))?\s*$/u.exec(part);
    if (!match) throw new Error("Use status ranges like 200-299, 301.");
    const from = Number(match[1]);
    const to = Number(match[2] ?? match[1]);
    if (from < 100 || to > 599 || from > to)
      throw new Error("Status ranges must be ordered between 100 and 599.");
    return { from, to };
  });
  if (!ranges.length)
    throw new Error("Add at least one accepted status range.");
  return ranges;
}

export function MonitorCreationForm({ workspaceId }: { workspaceId: string }) {
  const [headers, setHeaders] = useState<HeaderDraft[]>([]);
  const [result, setResult] = useState<TestResult>();
  const [message, setMessage] = useState<string>();
  const [createdId, setCreatedId] = useState<string>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState<"test" | "save">();

  function payload(form: HTMLFormElement) {
    const data = new FormData(form);
    const headerEntries = headers.filter(({ name, value }) => name && value);
    return {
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
        : undefined,
      failureThreshold: Number(data.get("failureThreshold")),
      recoveryThreshold: Number(data.get("recoveryThreshold")),
      tags: String(data.get("tags"))
        .split(",")
        .map((tag) => tag.trim())
        .filter(Boolean),
      headers: Object.fromEntries(
        headerEntries.map(({ name, value }) => [name.trim(), value]),
      ),
      enabled: data.get("enabled") === "on",
    };
  }

  async function submit(form: HTMLFormElement, action: "test" | "save") {
    if (!form.reportValidity()) return;
    try {
      setBusy(action);
      setError(undefined);
      setMessage(undefined);
      if (action === "save") setCreatedId(undefined);
      const body = payload(form);
      if (action === "test") {
        const tested = await apiRequest<TestResult>(
          `/api/v1/workspaces/${workspaceId}/monitors/test-configuration`,
          { method: "POST", body },
        );
        setResult(tested);
      } else {
        const created = await apiRequest<{ id: string }>(
          `/api/v1/workspaces/${workspaceId}/monitors`,
          {
            method: "POST",
            headers: { "Idempotency-Key": crypto.randomUUID() },
            body,
          },
        );
        invalidateMonitorPageCache(workspaceId);
        setCreatedId(created.id);
        setMessage("Monitor created and scheduled for its first check.");
      }
    } catch (cause) {
      setError(
        cause instanceof ApiError || cause instanceof Error
          ? cause.message
          : "The monitor request failed.",
      );
    } finally {
      setBusy(undefined);
    }
  }

  return (
    <form
      className="monitor-form"
      onSubmit={(event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        void submit(event.currentTarget, "save");
      }}
    >
      {message && <Feedback tone="success">{message}</Feedback>}
      {createdId && (
        <Feedback>
          The safe test was independent from uptime. Scheduled monitoring is now
          authoritative.{" "}
          <Link href={`/workspaces/${workspaceId}/monitors/${createdId}`}>
            Follow the first scheduled result
          </Link>{" "}
          on the monitor detail page.
        </Feedback>
      )}
      {error && <Feedback tone="error">{error}</Feedback>}
      <section className="monitor-form__section">
        <h2>Endpoint</h2>
        <Field name="name" label="Monitor name" maxLength={100} required />
        <Field
          name="url"
          label="HTTPS endpoint URL"
          type="url"
          maxLength={2048}
          pattern="https://.*"
          required
          hint="Public HTTP and HTTPS targets are revalidated before every request."
        />
        <label>
          Method
          <select name="method" defaultValue="GET">
            <option>GET</option>
            <option>HEAD</option>
          </select>
        </label>
        <label>
          Check interval
          <select name="intervalSeconds" defaultValue="60">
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
          defaultValue={10000}
          required
        />
      </section>
      <section className="monitor-form__section">
        <h2>Assertions and incidents</h2>
        <Field
          name="statuses"
          label="Accepted status ranges"
          defaultValue="200-299"
          required
          hint="Comma-separated ranges, for example 200-299, 301."
        />
        <Field
          name="maxLatencyMs"
          label="Maximum latency (optional milliseconds)"
          type="number"
          min={1}
        />
        <Field
          name="failureThreshold"
          label="Failures before incident"
          type="number"
          min={2}
          max={5}
          defaultValue={3}
          required
        />
        <Field
          name="recoveryThreshold"
          label="Successes before recovery"
          type="number"
          min={1}
          max={3}
          defaultValue={2}
          required
        />
        <Field name="tags" label="Tags" hint="Comma-separated labels." />
        <label className="monitor-form__checkbox">
          <input name="enabled" type="checkbox" defaultChecked /> Start
          scheduled checks after saving
        </label>
      </section>
      <section className="monitor-form__section">
        <h2>Secret request headers</h2>
        <p>
          Values are masked, encrypted when saved, and never returned by the
          API. A test sends them once but does not save them.
        </p>
        {headers.map((header, index) => (
          <div className="monitor-header-row" key={header.id}>
            <Field
              label={`Header ${index + 1} name`}
              value={header.name}
              onChange={(event) =>
                setHeaders((items) =>
                  items.map((item) =>
                    item.id === header.id
                      ? { ...item, name: event.target.value }
                      : item,
                  ),
                )
              }
            />
            <Field
              label={`Header ${index + 1} value`}
              type="password"
              autoComplete="new-password"
              value={header.value}
              onChange={(event) =>
                setHeaders((items) =>
                  items.map((item) =>
                    item.id === header.id
                      ? { ...item, value: event.target.value }
                      : item,
                  ),
                )
              }
            />
            <Button
              type="button"
              variant="secondary"
              onClick={() =>
                setHeaders((items) =>
                  items.filter((item) => item.id !== header.id),
                )
              }
            >
              Remove
            </Button>
          </div>
        ))}
        <Button
          type="button"
          variant="secondary"
          onClick={() =>
            setHeaders((items) => [
              ...items,
              { id: crypto.randomUUID(), name: "", value: "" },
            ])
          }
        >
          Add header
        </Button>
      </section>
      <section className="monitor-form__section">
        <h2>Safe test</h2>
        <p>
          This independent test uses the current form values. It does not save
          the monitor, schedule checks, change health, or create incidents.
        </p>
        <Button
          type="button"
          variant="secondary"
          disabled={Boolean(busy)}
          onClick={(event) => {
            if (event.currentTarget.form)
              void submit(event.currentTarget.form, "test");
          }}
        >
          {busy === "test" ? "Testing…" : "Run safe test"}
        </Button>
        {result && (
          <Feedback tone={result.outcome === "SUCCESS" ? "success" : "error"}>
            <strong>{result.outcome}</strong> ·{" "}
            {result.durationMs == null
              ? (result.safeErrorCode ?? "No latency available")
              : `${result.durationMs} ms`}
            {result.statusCode ? ` · HTTP ${result.statusCode}` : ""}
          </Feedback>
        )}
      </section>
      <Button type="submit" disabled={Boolean(busy)}>
        {busy === "save" ? "Creating…" : "Create monitor"}
      </Button>
    </form>
  );
}
