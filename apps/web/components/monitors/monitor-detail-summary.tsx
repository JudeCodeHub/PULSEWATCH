"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ApiError, apiRequest } from "../../lib/api-client";
import { Button, Feedback } from "../ui";
import { useWorkspaceUpdates } from "../workspace/workspace-update-provider";

interface MonitorDetail {
  id: string;
  name: string;
  url: string;
  method: string;
  intervalSeconds: number;
  timeoutMs: number;
  assertions: { acceptedStatusRanges: Array<{ from: number; to: number }> };
  maxLatencyMs: number | null;
  failureThreshold: number;
  recoveryThreshold: number;
  tags: string[];
  enabled: boolean;
  hasCustomHeaders: boolean;
  state: {
    health: string;
    lastObservedHealth: string | null;
    lastResultAt: string | null;
    failureStreak: number;
    recoveryStreak: number;
    activeIncidentId: string | null;
  } | null;
  latestObservation: {
    scheduledAt: string;
    completedAt: string;
    outcome: string;
    failureCategory: string | null;
    statusCode: number | null;
    durationMs: number | null;
    region: string;
    safeErrorCode: string | null;
  } | null;
  maintenance: {
    active: Array<{
      id: string;
      title: string;
      description: string;
      startsAt: string;
      endsAt: string;
    }>;
  };
}

export function MonitorDetailSummary({
  workspaceId,
  monitorId,
}: {
  workspaceId: string;
  monitorId: string;
}) {
  const [monitor, setMonitor] = useState<MonitorDetail>();
  const [loadedAt, setLoadedAt] = useState<number>();
  const [error, setError] = useState<string>();
  const load = useCallback(async () => {
    try {
      const value = await apiRequest<MonitorDetail>(
        `/api/v1/workspaces/${workspaceId}/monitors/${monitorId}`,
      );
      setMonitor(value);
      setLoadedAt(Date.now());
      setError(undefined);
    } catch (cause) {
      setError(
        cause instanceof ApiError
          ? cause.message
          : "Monitor details could not be loaded.",
      );
    }
  }, [monitorId, workspaceId]);
  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);
  useWorkspaceUpdates(["monitors"], load);
  if (!monitor && !error) return <Feedback>Loading monitor…</Feedback>;
  if (!monitor) return <Feedback tone="error">{error}</Feedback>;

  const lastResultAt = monitor.state?.lastResultAt
    ? Date.parse(monitor.state.lastResultAt)
    : Number.NaN;
  const staleAfterMs = Math.max(monitor.intervalSeconds * 2, 120) * 1_000;
  const fresh =
    monitor.enabled &&
    Number.isFinite(lastResultAt) &&
    (loadedAt ?? 0) - lastResultAt <= staleAfterMs;
  const currentHealth = !monitor.enabled
    ? "PAUSED"
    : fresh
      ? (monitor.state?.health ?? "PENDING")
      : "UNKNOWN";
  const hasActiveIncident = Boolean(monitor.state?.activeIncidentId);
  const qualifiedHealth = hasActiveIncident
    ? currentHealth === "UNKNOWN"
      ? "ACTIVE INCIDENT · MONITORING UNKNOWN"
      : `${currentHealth} · ACTIVE INCIDENT`
    : currentHealth;
  const statusRanges = monitor.assertions.acceptedStatusRanges
    .map(({ from, to }) => (from === to ? String(from) : `${from}-${to}`))
    .join(", ");

  return (
    <div className="monitor-detail-layout">
      {error && (
        <Feedback tone="error">
          {error} <Button onClick={load}>Try again</Button>
        </Feedback>
      )}
      {monitor.maintenance.active.length > 0 && (
        <Feedback>
          <strong>Maintenance active:</strong>{" "}
          {monitor.maintenance.active
            .map(
              (window) =>
                `${window.title} until ${new Date(window.endsAt).toLocaleString()}`,
            )
            .join("; ")}
        </Feedback>
      )}
      {hasActiveIncident && currentHealth === "UNKNOWN" && (
        <Feedback tone="error">
          <strong>
            The incident is still active, but current monitoring is unknown.
          </strong>{" "}
          The last observed state remains historical context only. PulseWatch
          cannot confirm recovery until fresh eligible observations resume.
        </Feedback>
      )}
      <section>
        <div className="monitor-detail-heading">
          <div>
            <p className="eyebrow">Current health</p>
            <h2>{qualifiedHealth}</h2>
          </div>
          <Link
            className="ui-button ui-button--secondary"
            href={`/workspaces/${workspaceId}/monitors/${monitor.id}/edit`}
          >
            Edit configuration
          </Link>
        </div>
        <dl className="monitor-detail-grid">
          <div>
            <dt>Freshness</dt>
            <dd>
              {!monitor.enabled
                ? "Paused"
                : fresh
                  ? "Fresh"
                  : `Stale after ${staleAfterMs / 1_000} seconds without a usable result`}
            </dd>
          </div>
          <div>
            <dt>Last observed health</dt>
            <dd>{monitor.state?.lastObservedHealth ?? "No observation yet"}</dd>
          </div>
          <div>
            <dt>Last observation</dt>
            <dd>
              {monitor.latestObservation
                ? new Date(
                    monitor.latestObservation.completedAt,
                  ).toLocaleString()
                : "No observation yet"}
            </dd>
          </div>
          <div>
            <dt>Probe region</dt>
            <dd>{monitor.latestObservation?.region ?? "Not available"}</dd>
          </div>
        </dl>
      </section>
      <section>
        <h2>Latest observation</h2>
        {monitor.latestObservation ? (
          <dl className="monitor-detail-grid">
            <div>
              <dt>Outcome</dt>
              <dd>{monitor.latestObservation.outcome}</dd>
            </div>
            <div>
              <dt>HTTP status</dt>
              <dd>{monitor.latestObservation.statusCode ?? "Not available"}</dd>
            </div>
            <div>
              <dt>Latency</dt>
              <dd>
                {monitor.latestObservation.durationMs == null
                  ? "Not available"
                  : `${monitor.latestObservation.durationMs} ms`}
              </dd>
            </div>
            <div>
              <dt>Error category</dt>
              <dd>
                {monitor.latestObservation.failureCategory ??
                  monitor.latestObservation.safeErrorCode ??
                  "None"}
              </dd>
            </div>
          </dl>
        ) : (
          <p>No checks have completed.</p>
        )}
      </section>
      <section>
        <h2>Configuration</h2>
        <dl className="monitor-detail-grid">
          <div>
            <dt>Request</dt>
            <dd>
              {monitor.method} {monitor.url}
            </dd>
          </div>
          <div>
            <dt>Schedule</dt>
            <dd>
              Every {monitor.intervalSeconds / 60} minute(s),{" "}
              {monitor.timeoutMs} ms timeout
            </dd>
          </div>
          <div>
            <dt>Accepted statuses</dt>
            <dd>{statusRanges}</dd>
          </div>
          <div>
            <dt>Maximum latency</dt>
            <dd>
              {monitor.maxLatencyMs == null
                ? "Not configured"
                : `${monitor.maxLatencyMs} ms`}
            </dd>
          </div>
          <div>
            <dt>Incident threshold</dt>
            <dd>{monitor.failureThreshold} consecutive failures</dd>
          </div>
          <div>
            <dt>Recovery threshold</dt>
            <dd>{monitor.recoveryThreshold} consecutive successes</dd>
          </div>
          <div>
            <dt>Secret headers</dt>
            <dd>
              {monitor.hasCustomHeaders ? "Configured and encrypted" : "None"}
            </dd>
          </div>
          <div>
            <dt>Tags</dt>
            <dd>{monitor.tags.length ? monitor.tags.join(", ") : "None"}</dd>
          </div>
        </dl>
      </section>
    </div>
  );
}
