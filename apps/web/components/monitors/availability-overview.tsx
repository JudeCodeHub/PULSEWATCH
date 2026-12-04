"use client";

import { useCallback, useEffect, useState } from "react";
import { ApiError, apiRequest } from "../../lib/api-client";
import { Button, Feedback } from "../ui";
import { useWorkspaceUpdates } from "../workspace/workspace-update-provider";

type ReportingWindow = "24h" | "7d" | "30d";
interface AvailabilityMetric {
  window: ReportingWindow;
  startsAt: string;
  endsAt: string;
  availabilityPercent: number | "N/A";
  coveragePercent: number | "N/A";
  coverageStatus: "COMPLETE" | "INCOMPLETE" | "NO_DATA";
  durations: {
    healthyMs: number;
    failedMs: number;
    unknownMs: number;
    excludedMs: number;
    eligibleMs: number;
  };
}

const windows: ReportingWindow[] = ["24h", "7d", "30d"];
const labels: Record<ReportingWindow, string> = {
  "24h": "Last 24 hours",
  "7d": "Last 7 days",
  "30d": "Last 30 days",
};
function percent(value: number | "N/A") {
  return value === "N/A" ? value : `${value.toFixed(2)}%`;
}
function hours(milliseconds: number) {
  return (milliseconds / 3_600_000).toFixed(1);
}

export function AvailabilityOverview({
  workspaceId,
  monitorId,
}: {
  workspaceId: string;
  monitorId: string;
}) {
  const [metrics, setMetrics] = useState<AvailabilityMetric[]>();
  const [error, setError] = useState<string>();
  const load = useCallback(async () => {
    try {
      const result = await Promise.all(
        windows.map((window) =>
          apiRequest<AvailabilityMetric>(
            `/api/v1/workspaces/${workspaceId}/monitors/${monitorId}/metrics?window=${window}`,
          ),
        ),
      );
      setMetrics(result);
      setError(undefined);
    } catch (cause) {
      setError(
        cause instanceof ApiError
          ? cause.message
          : "Availability metrics could not be loaded.",
      );
    }
  }, [monitorId, workspaceId]);
  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);
  useWorkspaceUpdates(["monitors"], load);

  if (!metrics && !error) return <Feedback>Loading availability…</Feedback>;
  if (!metrics)
    return (
      <Feedback tone="error">
        {error} <Button onClick={load}>Try again</Button>
      </Feedback>
    );
  return (
    <section
      className="availability-section"
      aria-labelledby="availability-heading"
    >
      <div className="availability-heading">
        <div>
          <h2 id="availability-heading">Availability and coverage</h2>
          <p>
            Availability uses observed healthy and failed time. Coverage shows
            how much eligible time had a usable observation.
          </p>
        </div>
        {error && (
          <Button variant="secondary" onClick={load}>
            Refresh
          </Button>
        )}
      </div>
      {error && <Feedback tone="error">{error}</Feedback>}
      <div className="availability-cards">
        {metrics.map((metric) => (
          <article key={metric.window} className="availability-card">
            <h3>{labels[metric.window]}</h3>
            <p className="availability-value">
              {percent(metric.availabilityPercent)}
            </p>
            {metric.availabilityPercent === "N/A" ? (
              <p>No healthy or failed observations are available.</p>
            ) : (
              <meter
                min="0"
                max="100"
                value={metric.availabilityPercent}
                aria-label={`${labels[metric.window]} availability ${percent(metric.availabilityPercent)}`}
              />
            )}
            <p>
              <strong>Coverage {percent(metric.coveragePercent)}</strong>
              {metric.coverageStatus === "INCOMPLETE" && (
                <span className="coverage-warning"> Incomplete</span>
              )}
              {metric.coverageStatus === "NO_DATA" && (
                <span className="coverage-warning"> No data</span>
              )}
            </p>
            {metric.coveragePercent !== "N/A" && (
              <meter
                className="coverage-meter"
                min="0"
                max="100"
                value={metric.coveragePercent}
                aria-label={`${labels[metric.window]} coverage ${percent(metric.coveragePercent)}`}
              />
            )}
          </article>
        ))}
      </div>
      <div className="monitor-table-scroll">
        <table className="monitor-table">
          <caption>Accessible availability and coverage data</caption>
          <thead>
            <tr>
              <th scope="col">Window</th>
              <th scope="col">Availability</th>
              <th scope="col">Coverage</th>
              <th scope="col">Coverage status</th>
              <th scope="col">Healthy hours</th>
              <th scope="col">Failed hours</th>
              <th scope="col">Unknown hours</th>
              <th scope="col">Excluded hours</th>
            </tr>
          </thead>
          <tbody>
            {metrics.map((metric) => (
              <tr key={metric.window}>
                <th scope="row">{labels[metric.window]}</th>
                <td>{percent(metric.availabilityPercent)}</td>
                <td>{percent(metric.coveragePercent)}</td>
                <td>
                  {metric.coverageStatus === "INCOMPLETE"
                    ? "Incomplete"
                    : metric.coverageStatus === "NO_DATA"
                      ? "No data"
                      : "Complete"}
                </td>
                <td>{hours(metric.durations.healthyMs)}</td>
                <td>{hours(metric.durations.failedMs)}</td>
                <td>{hours(metric.durations.unknownMs)}</td>
                <td>{hours(metric.durations.excludedMs)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
