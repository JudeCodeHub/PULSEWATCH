"use client";

import { useCallback, useEffect, useState } from "react";
import { ApiError, apiRequest } from "../../lib/api-client";
import { Button, Dialog, Feedback } from "../ui";

interface PublicComponent {
  name: string;
  state: "Operational" | "Disrupted" | "Maintenance" | "Unknown";
  notice: string | null;
  observedAt: string | null;
}

interface PublicPage {
  slug: string;
  title: string;
  description: string;
  publishedAt: string;
  state: PublicComponent["state"];
  dataFreshness: string;
  region: string | null;
  components: PublicComponent[];
}

interface PublicIncidentUpdate {
  type: string;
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

interface PreviewResponse {
  page: PublicPage;
  incidents: PublicIncident[];
}

interface StatusPage {
  id: string;
  title: string;
  version: number;
  publishedAt: string | null;
}

function errorMessage(cause: unknown, fallback: string) {
  return cause instanceof ApiError || cause instanceof Error
    ? cause.message
    : fallback;
}

export function StatusPagePublishPreview({
  workspaceId,
  page,
  open,
  onOpenChange,
  onPublished,
}: {
  workspaceId: string;
  page: StatusPage;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPublished: () => void | Promise<void>;
}) {
  const [data, setData] = useState<PreviewResponse>();
  const [loading, setLoading] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [error, setError] = useState<string>();

  const base =
    `/api/v1/workspaces/${workspaceId}/status-pages/${page.id}` as const;

  const loadPreview = useCallback(async () => {
    setData(undefined);
    setError(undefined);
    setLoading(true);
    try {
      setData(await apiRequest<PreviewResponse>(`${base}/preview`));
    } catch (cause) {
      setError(errorMessage(cause, "Preview could not be loaded."));
    } finally {
      setLoading(false);
    }
  }, [base]);

  useEffect(() => {
    if (open) void Promise.resolve().then(loadPreview);
  }, [loadPreview, open]);

  async function publish() {
    try {
      setPublishing(true);
      setError(undefined);
      await apiRequest(`${base}/publish`, {
        method: "POST",
        headers: { "If-Match": `"${page.version}"` },
      });
      onOpenChange(false);
      await onPublished();
    } catch (cause) {
      setError(errorMessage(cause, "Status page could not be published."));
    } finally {
      setPublishing(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={`Preview “${page.title}”`}
      description="This is exactly what visitors will see at the public link."
    >
      <div className="status-page-preview">
        {loading && <Feedback>Loading preview…</Feedback>}
        {error && <Feedback tone="error">{error}</Feedback>}
        {data && (
          <>
            <p>
              Overall: <strong>{data.page.state}</strong> · Data as of{" "}
              {new Intl.DateTimeFormat(undefined, {
                dateStyle: "medium",
                timeStyle: "short",
              }).format(new Date(data.page.dataFreshness))}
              {data.page.region ? ` · Region “${data.page.region}”` : ""}
            </p>
            <Feedback>
              Status reflects sampled checks from a single monitoring region;
              brief monitoring gaps show as Unknown rather than as a successful
              check.
            </Feedback>
            {!data.page.components.length ? (
              <Feedback>No components selected yet.</Feedback>
            ) : (
              <ul className="status-page-preview-components">
                {data.page.components.map((component) => (
                  <li key={component.name}>
                    <strong>{component.name}</strong>: {component.state}
                    {component.notice && <span> — {component.notice}</span>}
                  </li>
                ))}
              </ul>
            )}
            <h3>Public incident history</h3>
            {!data.incidents.length ? (
              <Feedback>No published incident updates yet.</Feedback>
            ) : (
              <ul className="status-page-preview-incidents">
                {data.incidents.map((incident) => (
                  <li key={incident.id}>
                    <strong>{incident.title}</strong>
                    <p>
                      Started{" "}
                      {new Intl.DateTimeFormat(undefined, {
                        dateStyle: "medium",
                        timeStyle: "short",
                      }).format(new Date(incident.startedAt))}
                      {incident.resolvedAt
                        ? ` · Resolved ${new Intl.DateTimeFormat(undefined, {
                            dateStyle: "medium",
                            timeStyle: "short",
                          }).format(new Date(incident.resolvedAt))}`
                        : ""}
                    </p>
                    <ul>
                      {incident.updates.map((update, index) => (
                        <li key={index}>{update.text}</li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            )}
            {!page.publishedAt && (
              <>
                <Feedback>
                  Publishing makes exactly the fields above visible to anyone
                  with the public link, with no sign-in required.
                </Feedback>
                <Button loading={publishing} onClick={publish}>
                  Confirm and publish
                </Button>
              </>
            )}
          </>
        )}
      </div>
    </Dialog>
  );
}
