"use client";

import { useCallback, useEffect, useState } from "react";
import { ApiError, apiRequest } from "../../lib/api-client";
import { Button, Feedback } from "../ui";

const STATUS_PAGE_QUOTA = 3;

interface StatusPageComponent {
  id: string;
  monitorId: string;
  publicName: string;
  position: number;
}

interface StatusPage {
  id: string;
  slug: string;
  title: string;
  description: string;
  publishedAt: string | null;
  version: number;
  components: StatusPageComponent[];
}

function errorMessage(cause: unknown, fallback: string) {
  return cause instanceof ApiError || cause instanceof Error
    ? cause.message
    : fallback;
}

export function StatusPageAdminList({ workspaceId }: { workspaceId: string }) {
  const [pages, setPages] = useState<StatusPage[]>();
  const [busy, setBusy] = useState<string>();
  const [message, setMessage] = useState<string>();
  const [error, setError] = useState<string>();

  const base = `/api/v1/workspaces/${workspaceId}/status-pages` as const;

  const load = useCallback(async () => {
    try {
      const items = await apiRequest<StatusPage[]>(base);
      setPages(items);
      setError(undefined);
    } catch (cause) {
      setError(errorMessage(cause, "Status pages could not be loaded."));
    }
  }, [base]);

  useEffect(() => void Promise.resolve().then(load), [load]);

  async function unpublish(page: StatusPage) {
    try {
      setBusy(page.id);
      await apiRequest(`${base}/${page.id}/unpublish`, {
        method: "POST",
        headers: { "If-Match": `"${page.version}"` },
      });
      setMessage(`“${page.title}” is no longer published.`);
      setError(undefined);
      await load();
    } catch (cause) {
      setError(errorMessage(cause, "Status page could not be unpublished."));
    } finally {
      setBusy(undefined);
    }
  }

  async function remove(page: StatusPage) {
    if (!globalThis.confirm(`Delete “${page.title}”? This cannot be undone.`))
      return;
    try {
      setBusy(page.id);
      await apiRequest(`${base}/${page.id}`, { method: "DELETE" });
      setMessage(`“${page.title}” deleted.`);
      setError(undefined);
      await load();
    } catch (cause) {
      setError(errorMessage(cause, "Status page could not be deleted."));
    } finally {
      setBusy(undefined);
    }
  }

  if (!pages && !error)
    return <Feedback>Loading status pages…</Feedback>;

  return (
    <div className="status-page-layout">
      {message && <Feedback tone="success">{message}</Feedback>}
      {error && <Feedback tone="error">{error}</Feedback>}

      <p>
        {pages?.length ?? 0} of {STATUS_PAGE_QUOTA} status pages used.
      </p>

      {!pages?.length ? (
        <Feedback>No status pages created yet.</Feedback>
      ) : (
        <ul className="status-page-list">
          {pages.map((page) => {
            const published = Boolean(page.publishedAt);
            const publicPath = `/status/${page.slug}`;
            return (
              <li key={page.id} className="status-page-card">
                <div className="status-page-heading">
                  <div>
                    <h3>{page.title}</h3>
                    <p>
                      {published ? "Published" : "Draft"} ·{" "}
                      {page.components.length} component
                      {page.components.length === 1 ? "" : "s"}
                    </p>
                    {published && (
                      <p>
                        Public link:{" "}
                        <a href={publicPath} target="_blank" rel="noreferrer">
                          {publicPath}
                        </a>
                      </p>
                    )}
                  </div>
                  <div className="status-page-actions">
                    {published && (
                      <Button
                        variant="secondary"
                        disabled={busy === page.id}
                        onClick={() => unpublish(page)}
                      >
                        Unpublish
                      </Button>
                    )}
                    <Button
                      variant="danger"
                      disabled={busy === page.id}
                      onClick={() => remove(page)}
                    >
                      Delete
                    </Button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
