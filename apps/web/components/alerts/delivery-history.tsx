"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ApiError, apiRequest } from "../../lib/api-client";
import { Button, Feedback } from "../ui";

type DeliveryStatus =
  "PENDING" | "RETRYING" | "SUCCEEDED" | "FAILED" | "SUPPRESSED";
interface DeliveryAttempt {
  id: string;
  outcome: "SUCCEEDED" | "RETRYABLE_FAILURE" | "PERMANENT_FAILURE";
  attemptedAt: string;
  durationMs: number;
  safeResponseCode: string | null;
  providerReference: string | null;
}
interface Delivery {
  id: string;
  status: DeliveryStatus;
  attemptCount: number;
  terminalReason: string | null;
  nextAttemptAt: string;
  createdAt: string;
  updatedAt: string;
  event: {
    id: string;
    type: string;
    incidentId: string;
    occurredAt: string;
    payloadVersion: number;
  };
  destination: {
    id: string;
    name: string;
    type: "EMAIL" | "WEBHOOK";
    version: number;
  };
  attempts: DeliveryAttempt[];
}
function safeLabel(value: string | null) {
  return value
    ? value.replaceAll("_", " ").toLowerCase()
    : "No additional safe detail";
}

export function DeliveryHistory({ workspaceId }: { workspaceId: string }) {
  const [items, setItems] = useState<Delivery[]>();
  const [status, setStatus] = useState<DeliveryStatus | "ALL">("ALL");
  const [error, setError] = useState<string>();
  const load = useCallback(async () => {
    try {
      const result = await apiRequest<{ items: Delivery[] }>(
        `/api/v1/workspaces/${workspaceId}/alert-destinations/history/deliveries`,
      );
      setItems(result.items);
      setError(undefined);
    } catch (cause) {
      setError(
        cause instanceof ApiError
          ? cause.message
          : "Delivery history could not be loaded.",
      );
    }
  }, [workspaceId]);
  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);
  const visible = useMemo(
    () =>
      items?.filter((item) => status === "ALL" || item.status === status) ?? [],
    [items, status],
  );

  if (!items && !error) return <Feedback>Loading delivery history…</Feedback>;
  if (!items)
    return (
      <Feedback tone="error">
        {error} <Button onClick={load}>Try again</Button>
      </Feedback>
    );
  return (
    <section
      className="delivery-history"
      aria-labelledby="delivery-history-heading"
    >
      <div className="delivery-history-heading">
        <div>
          <h2 id="delivery-history-heading">Notification delivery history</h2>
          <p>
            Provider-safe results and retry state for incident notifications.
            Message contents and destination secrets are not displayed.
          </p>
        </div>
        <Button variant="secondary" onClick={load}>
          Refresh
        </Button>
      </div>
      {error && <Feedback tone="error">{error}</Feedback>}
      <label>
        Delivery status
        <select
          value={status}
          onChange={(event) => setStatus(event.target.value as typeof status)}
        >
          <option value="ALL">All outcomes</option>
          {["PENDING", "RETRYING", "SUCCEEDED", "FAILED", "SUPPRESSED"].map(
            (value) => (
              <option key={value}>{value}</option>
            ),
          )}
        </select>
      </label>
      {visible.length === 0 ? (
        <Feedback>No deliveries match this status.</Feedback>
      ) : (
        <ul className="delivery-list">
          {visible.map((delivery) => (
            <li key={delivery.id}>
              <details>
                <summary>
                  <span>
                    <strong>{delivery.destination.name}</strong> ·{" "}
                    {delivery.event.type.replaceAll("_", " ")}
                  </span>
                  <span
                    className={`delivery-status delivery-status--${delivery.status.toLowerCase()}`}
                  >
                    {delivery.status}
                  </span>
                </summary>
                <div className="delivery-detail">
                  <dl>
                    <div>
                      <dt>Destination</dt>
                      <dd>
                        {delivery.destination.type} · configuration version{" "}
                        {delivery.destination.version}
                      </dd>
                    </div>
                    <div>
                      <dt>Incident</dt>
                      <dd>
                        <Link
                          href={`/workspaces/${workspaceId}/incidents/${delivery.event.incidentId}`}
                        >
                          View incident
                        </Link>
                      </dd>
                    </div>
                    <div>
                      <dt>Created</dt>
                      <dd>{new Date(delivery.createdAt).toLocaleString()}</dd>
                    </div>
                    <div>
                      <dt>Attempts</dt>
                      <dd>{delivery.attemptCount}</dd>
                    </div>
                    <div>
                      <dt>Safe explanation</dt>
                      <dd>{safeLabel(delivery.terminalReason)}</dd>
                    </div>
                    {(delivery.status === "PENDING" ||
                      delivery.status === "RETRYING") && (
                      <div>
                        <dt>Next retry</dt>
                        <dd>
                          {new Date(delivery.nextAttemptAt).toLocaleString()}
                        </dd>
                      </div>
                    )}
                  </dl>
                  {delivery.attempts.length === 0 ? (
                    <p>
                      No provider attempt was made. This can indicate pending
                      work or suppression before delivery.
                    </p>
                  ) : (
                    <ol className="delivery-attempts">
                      {delivery.attempts.map((attempt, index) => (
                        <li key={attempt.id}>
                          <strong>
                            Attempt {index + 1}: {safeLabel(attempt.outcome)}
                          </strong>
                          <span>
                            {new Date(attempt.attemptedAt).toLocaleString()} ·{" "}
                            {attempt.durationMs} ms
                          </span>
                          <span>
                            {safeLabel(attempt.safeResponseCode)}
                            {attempt.providerReference
                              ? ` · Provider reference ${attempt.providerReference}`
                              : ""}
                          </span>
                        </li>
                      ))}
                    </ol>
                  )}
                </div>
              </details>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
