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
  components: PublicComponent[];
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
  const [error, setError] = useState<string>();

  const load = useCallback(async () => {
    try {
      setPage(
        await apiRequest<PublicPage>(`/api/v1/public/status-pages/${slug}`),
      );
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
          Data as of {formatInstant(page.dataFreshness)} (single-region
          monitoring)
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
    </main>
  );
}
