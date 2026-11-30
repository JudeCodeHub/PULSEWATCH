"use client";

import { useEffect, useState } from "react";
import { ApiError, apiRequest } from "../../lib/api-client";
import { Feedback } from "../ui";

interface IncidentDetail {
  id: string;
  monitorName: string;
  observedStartAt: string;
  detectedAt: string;
  acknowledgedAt: string | null;
  recoveryStartedAt: string | null;
  resolvedAt: string | null;
}

export function IncidentSummary({
  workspaceId,
  incidentId,
}: {
  workspaceId: string;
  incidentId: string;
}) {
  const [incident, setIncident] = useState<IncidentDetail>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    void apiRequest<IncidentDetail>(
      `/api/v1/workspaces/${workspaceId}/incidents/${incidentId}`,
    )
      .then(setIncident)
      .catch((cause) =>
        setError(
          cause instanceof ApiError
            ? cause.message
            : "Incident could not be loaded.",
        ),
      );
  }, [incidentId, workspaceId]);
  if (error) return <Feedback tone="error">{error}</Feedback>;
  if (!incident) return <Feedback>Loading incident…</Feedback>;
  return (
    <section>
      <h2>{incident.monitorName}</h2>
      <dl className="incident-summary">
        <div>
          <dt>Status</dt>
          <dd>{incident.resolvedAt ? "Resolved" : "Active"}</dd>
        </div>
        <div>
          <dt>First observed failure</dt>
          <dd>{new Date(incident.observedStartAt).toLocaleString()}</dd>
        </div>
        <div>
          <dt>Detected</dt>
          <dd>{new Date(incident.detectedAt).toLocaleString()}</dd>
        </div>
        <div>
          <dt>Acknowledged</dt>
          <dd>
            {incident.acknowledgedAt
              ? new Date(incident.acknowledgedAt).toLocaleString()
              : "Not yet"}
          </dd>
        </div>
      </dl>
    </section>
  );
}
