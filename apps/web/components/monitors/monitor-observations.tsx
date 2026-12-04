"use client";

import { useCallback, useEffect, useState } from "react";
import { ApiError, apiRequest } from "../../lib/api-client";
import { Button, Feedback } from "../ui";
import { useWorkspaceUpdates } from "../workspace/workspace-update-provider";

interface LatencyMetric {
  latency: {
    p50Ms: number | null;
    p95Ms: number | null;
    meanMs: number | null;
    maxMs: number | null;
    sampleCount: number;
    failureCount: number;
  };
}
interface CheckResult {
  id: string;
  scheduledAt: string;
  completedAt: string;
  outcome: string;
  failureCategory: string | null;
  statusCode: number | null;
  durationMs: number | null;
  region: string;
  safeErrorCode: string | null;
}
interface CheckPage {
  items: CheckResult[];
  nextCursor: string | null;
}

export function MonitorObservations({
  workspaceId,
  monitorId,
}: {
  workspaceId: string;
  monitorId: string;
}) {
  const [latency, setLatency] = useState<LatencyMetric["latency"]>();
  const [checks, setChecks] = useState<CheckResult[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>();
  const [error, setError] = useState<string>();
  const [loadingMore, setLoadingMore] = useState(false);

  const load = useCallback(async () => {
    try {
      const [metric, page] = await Promise.all([
        apiRequest<LatencyMetric>(
          `/api/v1/workspaces/${workspaceId}/monitors/${monitorId}/metrics?window=24h`,
        ),
        apiRequest<CheckPage>(
          `/api/v1/workspaces/${workspaceId}/monitors/${monitorId}/checks?limit=25`,
        ),
      ]);
      setLatency(metric.latency);
      setChecks(page.items);
      setNextCursor(page.nextCursor);
      setError(undefined);
    } catch (cause) {
      setError(
        cause instanceof ApiError
          ? cause.message
          : "Observations could not be loaded.",
      );
    }
  }, [monitorId, workspaceId]);
  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);
  useWorkspaceUpdates(["monitors"], load);

  async function loadMore() {
    if (!nextCursor) return;
    try {
      setLoadingMore(true);
      const page = await apiRequest<CheckPage>(
        `/api/v1/workspaces/${workspaceId}/monitors/${monitorId}/checks?limit=25&cursor=${encodeURIComponent(nextCursor)}`,
      );
      setChecks((current) => [...current, ...page.items]);
      setNextCursor(page.nextCursor);
    } catch (cause) {
      setError(
        cause instanceof ApiError
          ? cause.message
          : "More checks could not be loaded.",
      );
    } finally {
      setLoadingMore(false);
    }
  }

  if (!latency && !error)
    return <Feedback>Loading latency and checks…</Feedback>;
  if (!latency)
    return (
      <Feedback tone="error">
        {error} <Button onClick={load}>Try again</Button>
      </Feedback>
    );
  return (
    <section className="observations-section" aria-labelledby="latency-heading">
      <h2 id="latency-heading">Latency and check history</h2>
      <p>
        Percentiles use successful eligible checks from the last 24 hours only.
        Failed checks are counted separately.
      </p>
      {error && <Feedback tone="error">{error}</Feedback>}
      <dl className="latency-summary">
        <div>
          <dt>p50 latency</dt>
          <dd>{latency.p50Ms == null ? "N/A" : `${latency.p50Ms} ms`}</dd>
        </div>
        <div>
          <dt>p95 latency</dt>
          <dd>{latency.p95Ms == null ? "N/A" : `${latency.p95Ms} ms`}</dd>
        </div>
        <div>
          <dt>Successful samples</dt>
          <dd>{latency.sampleCount}</dd>
        </div>
        <div>
          <dt>Eligible failures</dt>
          <dd>{latency.failureCount}</dd>
        </div>
      </dl>
      {checks.length === 0 ? (
        <Feedback>No checks have completed.</Feedback>
      ) : (
        <div className="monitor-table-scroll">
          <table className="monitor-table">
            <caption>Recent scheduled checks</caption>
            <thead>
              <tr>
                <th scope="col">Scheduled</th>
                <th scope="col">Outcome</th>
                <th scope="col">Response</th>
                <th scope="col">Region</th>
              </tr>
            </thead>
            <tbody>
              {checks.map((check) => (
                <tr key={check.id}>
                  <th scope="row">
                    {new Date(check.scheduledAt).toLocaleString()}
                  </th>
                  <td>
                    <strong>{check.outcome}</strong>
                    {check.outcome !== "SUCCESS" && (
                      <small>
                        {check.failureCategory ??
                          check.safeErrorCode ??
                          "Monitoring result unavailable"}
                      </small>
                    )}
                  </td>
                  <td>
                    {check.outcome === "SUCCESS" ? (
                      <>
                        {check.durationMs == null
                          ? "Latency unavailable"
                          : `${check.durationMs} ms`}
                        {check.statusCode ? ` · HTTP ${check.statusCode}` : ""}
                      </>
                    ) : (
                      <>
                        Failure
                        {check.statusCode ? ` · HTTP ${check.statusCode}` : ""}
                      </>
                    )}
                  </td>
                  <td>{check.region}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {nextCursor && (
        <Button variant="secondary" loading={loadingMore} onClick={loadMore}>
          Load older checks
        </Button>
      )}
    </section>
  );
}
