"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ApiError, apiRequest } from "../../lib/api-client";
import { Button, Feedback, Field } from "../ui";

interface AuditLogEntry {
  id: string;
  action: string;
  resourceType: string;
  resourceId: string;
  changedFields: string[];
  requestId: string;
  createdAt: string;
  actorId: string | null;
  actorEmail: string | null;
}
interface AuditLogPage {
  items: AuditLogEntry[];
  nextCursor: string | null;
}

function displayInstant(value: string) {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

export function AuditLogViewer({ workspaceId }: { workspaceId: string }) {
  const [action, setAction] = useState("");
  const [resourceType, setResourceType] = useState("");
  const [cursor, setCursor] = useState<string>();
  const [history, setHistory] = useState<Array<string | undefined>>([]);
  const [page, setPage] = useState<AuditLogPage>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();
  const [reload, setReload] = useState(0);
  const query = useMemo(() => {
    const params = new URLSearchParams({ limit: "25" });
    if (action.trim()) params.set("action", action.trim());
    if (resourceType.trim()) params.set("resourceType", resourceType.trim());
    if (cursor) params.set("cursor", cursor);
    return params.toString();
  }, [action, cursor, resourceType]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) {
        setLoading(true);
        setError(undefined);
      }
      void apiRequest<AuditLogPage>(
        `/api/v1/workspaces/${workspaceId}/audit-logs?${query}`,
      )
        .then((result) => {
          if (active) setPage(result);
        })
        .catch((cause) => {
          if (active)
            setError(
              cause instanceof ApiError
                ? cause.message
                : "Audit log could not be loaded.",
            );
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    });
    return () => {
      active = false;
    };
  }, [query, reload, workspaceId]);

  const applyFilters = useCallback(() => {
    setCursor(undefined);
    setHistory([]);
    setReload((value) => value + 1);
  }, []);

  return (
    <div className="audit-log-layout">
      <form
        className="audit-log-filters"
        onSubmit={(event) => {
          event.preventDefault();
          applyFilters();
        }}
      >
        <Field
          label="Action"
          value={action}
          onChange={(event) => setAction(event.target.value)}
          hint="Exact match, e.g. incident.acknowledged"
        />
        <Field
          label="Resource type"
          value={resourceType}
          onChange={(event) => setResourceType(event.target.value)}
          hint="Exact match, e.g. incident"
        />
        <Button type="submit">Apply filters</Button>
      </form>
      {loading && <Feedback>Loading audit log…</Feedback>}
      {error && (
        <Feedback tone="error">
          {error}{" "}
          <Button
            variant="secondary"
            onClick={() => setReload((value) => value + 1)}
          >
            Try again
          </Button>
        </Feedback>
      )}
      {!loading && !error && page?.items.length === 0 && (
        <Feedback>No audit log entries match these filters.</Feedback>
      )}
      {!loading && !error && page && page.items.length > 0 && (
        <div className="monitor-table-scroll">
          <table className="monitor-table">
            <caption>Workspace audit log</caption>
            <thead>
              <tr>
                <th scope="col">When</th>
                <th scope="col">Actor</th>
                <th scope="col">Action</th>
                <th scope="col">Resource</th>
                <th scope="col">Changed fields</th>
              </tr>
            </thead>
            <tbody>
              {page.items.map((entry) => (
                <tr key={entry.id}>
                  <td>{displayInstant(entry.createdAt)}</td>
                  <td>{entry.actorEmail ?? "System"}</td>
                  <td>{entry.action}</td>
                  <td>
                    {entry.resourceType} · {entry.resourceId}
                  </td>
                  <td>
                    {entry.changedFields.length > 0
                      ? entry.changedFields.join(", ")
                      : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {!loading && !error && page && (
        <nav className="monitor-pagination" aria-label="Audit log pages">
          <Button
            variant="secondary"
            disabled={!history.length}
            onClick={() => {
              const previous = history.at(-1);
              setHistory((items) => items.slice(0, -1));
              setCursor(previous);
            }}
          >
            Previous
          </Button>
          <Button
            variant="secondary"
            disabled={!page.nextCursor}
            onClick={() => {
              setHistory((items) => [...items, cursor]);
              setCursor(page.nextCursor ?? undefined);
            }}
          >
            Next
          </Button>
        </nav>
      )}
    </div>
  );
}
