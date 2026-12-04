"use client";

import { useCallback, useEffect, useState } from "react";
import { ApiError, apiRequest } from "../../lib/api-client";
import { Feedback } from "../ui";

type PublicComponentState =
  "Operational" | "Disrupted" | "Maintenance" | "Unknown";

interface PublicComponent {
  name: string;
  state: PublicComponentState;
  notice: string | null;
  observedAt: string | null;
}

interface PublicPage {
  slug: string;
  title: string;
  description: string;
  publishedAt: string;
  state: PublicComponentState;
  dataFreshness: string;
  region: string | null;
  components: PublicComponent[];
}

type PublicIncidentUpdateType =
  "OPENED" | "ACKNOWLEDGED" | "UPDATE" | "RECOVERY_STARTED" | "RESOLVED";

const UPDATE_TYPE_LABEL: Record<PublicIncidentUpdateType, string> = {
  OPENED: "Opened",
  ACKNOWLEDGED: "Acknowledged",
  UPDATE: "Update",
  RECOVERY_STARTED: "Recovering",
  RESOLVED: "Resolved",
};

interface PublicIncidentUpdate {
  type: PublicIncidentUpdateType;
  text: string | null;
  createdAt: string;
}

interface PublicIncident {
  id: string;
  title: string;
  startedAt: string;
  resolvedAt: string | null;
  updates: PublicIncidentUpdate[];
}

function errorMessage(cause: unknown, fallback: string) {
  if (cause instanceof ApiError && cause.status === 404) {
    return "This status page could not be found.";
  }
  return cause instanceof ApiError || cause instanceof Error
    ? cause.message
    : fallback;
}

function formatInstant(value: string) {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

export function PublicStatusPage({ slug }: { slug: string }) {
  const [page, setPage] = useState<PublicPage>();
  const [incidents, setIncidents] = useState<PublicIncident[]>([]);
  const [error, setError] = useState<string>();

  const load = useCallback(async () => {
    try {
      const [pageResult, incidentsResult] = await Promise.all([
        apiRequest<PublicPage>(`/api/v1/public/status-pages/${slug}`),
        apiRequest<PublicIncident[]>(
          `/api/v1/public/status-pages/${slug}/incidents`,
        ),
      ]);
      setPage(pageResult);
      setIncidents(incidentsResult);
      setError(undefined);
    } catch (cause) {
      setError(errorMessage(cause, "This status page could not be loaded."));
    }
  }, [slug]);

  useEffect(() => void Promise.resolve().then(load), [load]);

  if (error) {
    return (
      <main className="public-status-page">
        <Feedback tone="error">{error}</Feedback>
      </main>
    );
  }

  if (!page) {
    return (
      <main className="public-status-page">
        <Feedback>Loading status…</Feedback>
      </main>
    );
  }

  return (
    <main className="public-status-page">
      <header className="public-status-header">
        <h1>{page.title}</h1>
        {page.description && <p>{page.description}</p>}
        <p className={`public-status-overall is-${page.state.toLowerCase()}`}>
          <span aria-hidden="true" className="public-status-dot" />
          Overall status: <strong>{page.state}</strong>
        </p>
        <p className="public-status-freshness">
          Data as of {formatInstant(page.dataFreshness)}
          {page.region ? ` · Monitored from region “${page.region}”` : ""}
        </p>
        <p className="public-status-uncertainty">
          Status is based on sampled checks from a single monitoring region,
          refreshed at least every 15 seconds. A brief gap in monitoring shows
          as Unknown rather than as a successful check.
        </p>
      </header>

      {!page.components.length ? (
        <Feedback>No components are published on this page yet.</Feedback>
      ) : (
        <ul className="public-status-components">
          {page.components.map((component) => (
            <li
              key={component.name}
              className={`public-status-component is-${component.state.toLowerCase()}`}
            >
              <span aria-hidden="true" className="public-status-dot" />
              <div>
                <strong>{component.name}</strong>
                <p>
                  {component.state}
                  {component.notice ? ` — ${component.notice}` : ""}
                </p>
                {component.observedAt && (
                  <p className="public-status-observed">
                    Last observed {formatInstant(component.observedAt)}
                  </p>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      <section
        className="public-status-incidents"
        aria-labelledby="public-status-incidents-heading"
      >
        <h2 id="public-status-incidents-heading">Incident history</h2>
        {!incidents.length ? (
          <Feedback>No incidents have been published.</Feedback>
        ) : (
          <ul>
            {incidents.map((incident) => (
              <li key={incident.id} className="public-status-incident">
                <h3>{incident.title}</h3>
                <p className="public-status-incident-meta">
                  Started {formatInstant(incident.startedAt)}
                  {incident.resolvedAt
                    ? ` · Resolved ${formatInstant(incident.resolvedAt)}`
                    : " · Ongoing"}
                </p>
                <ol className="public-status-incident-updates">
                  {incident.updates.map((update, index) => (
                    <li key={index}>
                      <span className="public-status-incident-update-type">
                        {UPDATE_TYPE_LABEL[update.type]}
                      </span>{" "}
                      <span className="public-status-incident-update-time">
                        {formatInstant(update.createdAt)}
                      </span>
                      {update.text && <p>{update.text}</p>}
                    </li>
                  ))}
                </ol>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
