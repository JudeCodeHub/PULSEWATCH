"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ApiError, apiRequest } from "../../lib/api-client";
import { Button, Feedback } from "../ui";
import { useWorkspaceUpdates } from "../workspace/workspace-update-provider";

type IncidentStatus = "all" | "active" | "resolved";
interface IncidentRow {
  id: string;
  monitorId: string;
  monitorName: string;
  observedStartAt: string;
  detectedAt: string;
  acknowledgedAt: string | null;
  recoveryStartedAt: string | null;
  resolvedAt: string | null;
}
interface IncidentPage {
  items: IncidentRow[];
  nextCursor: string | null;
}

function displayInstant(value: string | null) {
  return value
    ? new Intl.DateTimeFormat(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(new Date(value))
    : "—";
}

export function IncidentList({ workspaceId }: { workspaceId: string }) {
  const [status, setStatus] = useState<IncidentStatus>("all");
  const [cursor, setCursor] = useState<string>();
  const [history, setHistory] = useState<Array<string | undefined>>([]);
  const [page, setPage] = useState<IncidentPage>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();
  const [reload, setReload] = useState(0);
  const query = useMemo(() => {
    const params = new URLSearchParams({ limit: "25" });
    if (status !== "all") params.set("status", status);
    if (cursor) params.set("cursor", cursor);
    return params.toString();
  }, [cursor, status]);
  const refresh = useCallback(() => setReload((value) => value + 1), []);
  useWorkspaceUpdates(["incidents"], refresh);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) {
        setLoading(true);
        setError(undefined);
      }
      void apiRequest<IncidentPage>(
        `/api/v1/workspaces/${workspaceId}/incidents?${query}`,
      )
        .then((result) => {
          if (active) setPage(result);
        })
        .catch((cause) => {
          if (active)
            setError(
              cause instanceof ApiError
                ? cause.message
                : "Incidents could not be loaded.",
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

  function changeStatus(value: IncidentStatus) {
    setStatus(value);
    setCursor(undefined);
    setHistory([]);
  }

  return (
    <div className="incident-list-layout">
      <div
        className="incident-filter"
        role="group"
        aria-label="Filter incidents by status"
      >
        {(["all", "active", "resolved"] as const).map((value) => (
          <Button
            key={value}
            variant={status === value ? "primary" : "secondary"}
            aria-pressed={status === value}
            onClick={() => changeStatus(value)}
          >
            {value[0]!.toUpperCase() + value.slice(1)}
          </Button>
        ))}
      </div>
      {loading && <Feedback>Loading incidents…</Feedback>}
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
        <Feedback>
          {status === "all"
            ? "No incidents have been detected."
            : `No ${status} incidents.`}
        </Feedback>
      )}
      {!loading && !error && page && page.items.length > 0 && (
        <div className="monitor-table-scroll">
          <table className="monitor-table">
            <caption>Canonical incident records</caption>
            <thead>
              <tr>
                <th scope="col">Monitor</th>
                <th scope="col">Status</th>
                <th scope="col">First observed</th>
                <th scope="col">Detected</th>
                <th scope="col">Recovery started</th>
                <th scope="col">Resolved</th>
                <th scope="col">Incident</th>
              </tr>
            </thead>
            <tbody>
              {page.items.map((incident) => (
                <tr key={incident.id}>
                  <th scope="row">
                    <Link
                      href={`/workspaces/${workspaceId}/monitors/${incident.monitorId}`}
                    >
                      {incident.monitorName}
                    </Link>
                  </th>
                  <td>
                    {incident.resolvedAt
                      ? "Resolved"
                      : incident.acknowledgedAt
                        ? "Active · acknowledged"
                        : "Active"}
                  </td>
                  <td>{displayInstant(incident.observedStartAt)}</td>
                  <td>{displayInstant(incident.detectedAt)}</td>
                  <td>{displayInstant(incident.recoveryStartedAt)}</td>
                  <td>{displayInstant(incident.resolvedAt)}</td>
                  <td>
                    <Link
                      href={`/workspaces/${workspaceId}/incidents/${incident.id}`}
                    >
                      View timeline
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {!loading && !error && page && (
        <nav className="monitor-pagination" aria-label="Incident pages">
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
