"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ApiError, apiRequest } from "../../lib/api-client";
import { Button, Feedback } from "../ui";
import { useWorkspaceUpdates } from "../workspace/workspace-update-provider";

interface MonitorSummary {
  id: string;
  name: string;
  createdAt: string;
  intervalSeconds: number;
  enabled: boolean;
  state: { health: string; lastResultAt: string | null } | null;
}

function isStale(monitor: MonitorSummary, now: number) {
  if (!monitor.enabled || monitor.state?.health === "PAUSED") return false;
  const freshnessBoundary = Math.max(monitor.intervalSeconds * 2, 120) * 1_000;
  const reference = monitor.state?.lastResultAt
    ? Date.parse(monitor.state.lastResultAt)
    : Date.parse(monitor.createdAt);
  return !Number.isFinite(reference) || now - reference > freshnessBoundary;
}
interface IncidentSummary {
  id: string;
  monitorId: string;
  monitorName: string;
  observedStartAt: string;
  detectedAt: string;
  acknowledgedAt: string | null;
}

function currentHealth(monitor: MonitorSummary, now: number) {
  if (!monitor.enabled || monitor.state?.health === "PAUSED") return "paused";
  const lastResult = monitor.state?.lastResultAt
    ? Date.parse(monitor.state.lastResultAt)
    : Number.NaN;
  const staleAfter = Math.max(monitor.intervalSeconds * 2, 120) * 1_000;
  if (!Number.isFinite(lastResult) || now - lastResult > staleAfter)
    return "unknown";
  if (monitor.state?.health === "DOWN") return "down";
  if (
    monitor.state?.health === "UNKNOWN" ||
    monitor.state?.health === "PENDING"
  )
    return "unknown";
  return "healthy";
}

export function WorkspaceDashboard({ workspaceId }: { workspaceId: string }) {
  const [monitors, setMonitors] = useState<MonitorSummary[]>([]);
  const [incidents, setIncidents] = useState<IncidentSummary[]>([]);
  const [loadedAt, setLoadedAt] = useState<number>();
  const [error, setError] = useState<string>();

  const load = useCallback(async () => {
    try {
      const monitorItems: MonitorSummary[] = [];
      let cursor: string | null = null;
      do {
        const query = new URLSearchParams({ limit: "100" });
        if (cursor) query.set("cursor", cursor);
        const page: { items: MonitorSummary[]; nextCursor: string | null } =
          await apiRequest(
            `/api/v1/workspaces/${workspaceId}/monitors?${query.toString()}`,
          );
        monitorItems.push(...page.items);
        cursor = page.nextCursor;
      } while (cursor);
      const active = await apiRequest<{ items: IncidentSummary[] }>(
        `/api/v1/workspaces/${workspaceId}/incidents?status=active&limit=100`,
      );
      setMonitors(monitorItems);
      setIncidents(active.items);
      setLoadedAt(Date.now());
      setError(undefined);
    } catch (cause) {
      setError(
        cause instanceof ApiError
          ? cause.message
          : "The workspace dashboard could not be loaded.",
      );
    }
  }, [workspaceId]);

  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);
  useWorkspaceUpdates(["monitors", "incidents"], load);

  if (!loadedAt && !error) return <Feedback>Loading dashboard…</Feedback>;
  const counts = { healthy: 0, down: 0, unknown: 0, paused: 0 };
  const now = loadedAt ?? 0;
  for (const monitor of monitors) counts[currentHealth(monitor, now)] += 1;
  const staleMonitors = monitors.filter((monitor) => isStale(monitor, now));
  const waitingForFirstCheck = monitors.filter(
    (monitor) =>
      monitor.enabled && !monitor.state?.lastResultAt && !isStale(monitor, now),
  );
  const monitorsById = new Map(
    monitors.map((monitor) => [monitor.id, monitor]),
  );

  return (
    <div className="dashboard-layout">
      {error && (
        <Feedback tone="error">
          {error} <Button onClick={load}>Try again</Button>
        </Feedback>
      )}
      {staleMonitors.length > 0 && (
        <Feedback tone="error">
          <strong>Monitoring is delayed.</strong> {staleMonitors.length} enabled{" "}
          {staleMonitors.length === 1 ? "monitor has" : "monitors have"} no
          fresh scheduled observation. Health is shown as unknown; PulseWatch is
          not treating the gap as uptime. Check scheduler, queue, worker, Redis,
          and database health.
        </Feedback>
      )}
      {monitors.length === 0 && (
        <section
          className="first-run-panel"
          aria-labelledby="first-monitor-heading"
        >
          <p className="eyebrow">First run</p>
          <h2 id="first-monitor-heading">Create your first monitor</h2>
          <p>
            Configure an endpoint, run an independent safe test, save it, and
            follow the monitor detail page until the first scheduled result
            completes.
          </p>
          <Link
            className="ui-button ui-button--primary"
            href={`/workspaces/${workspaceId}/monitors/new`}
          >
            Create first monitor
          </Link>
        </section>
      )}
      {waitingForFirstCheck.length > 0 && (
        <Feedback>
          <strong>Waiting for the first scheduled check.</strong> The monitor is
          saved and queued for execution.{" "}
          <Link
            href={`/workspaces/${workspaceId}/monitors/${waitingForFirstCheck[0]!.id}`}
          >
            Follow {waitingForFirstCheck[0]!.name}
          </Link>{" "}
          to see the completed observation; this dashboard refreshes every 15
          seconds.
        </Feedback>
      )}
      <section aria-labelledby="health-summary">
        <h2 id="health-summary">Current monitor health</h2>
        <p>
          Fresh state refreshes every 15 seconds. Stale monitors count as
          unknown.
        </p>
        <dl className="dashboard-summary">
          {Object.entries(counts).map(([label, value]) => (
            <div key={label} className={`dashboard-summary--${label}`}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </section>
      <section aria-labelledby="active-incidents">
        <h2 id="active-incidents">Active incidents</h2>
        {incidents.length === 0 ? (
          <p>No active incidents.</p>
        ) : (
          <ul className="dashboard-incidents">
            {incidents.map((incident) => {
              const affectedMonitor = monitorsById.get(incident.monitorId);
              const monitoringHealth = affectedMonitor
                ? currentHealth(affectedMonitor, now)
                : "unknown";
              return (
                <li key={incident.id}>
                  <div>
                    <strong>{incident.monitorName}</strong>
                    <span>
                      Detected{" "}
                      {new Intl.DateTimeFormat(undefined, {
                        dateStyle: "medium",
                        timeStyle: "short",
                      }).format(new Date(incident.detectedAt))}
                    </span>
                    <span
                      className={
                        monitoringHealth === "unknown"
                          ? "incident-monitoring-warning"
                          : undefined
                      }
                    >
                      {monitoringHealth === "unknown"
                        ? "Incident active · current monitoring unknown"
                        : `Incident active · current monitoring ${monitoringHealth}`}
                    </span>
                  </div>
                  <Link
                    href={`/workspaces/${workspaceId}/incidents/${incident.id}`}
                  >
                    View incident
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
