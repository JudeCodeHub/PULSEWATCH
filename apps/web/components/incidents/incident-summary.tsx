"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ApiError, apiRequest } from "../../lib/api-client";
import { Button, Feedback } from "../ui";
import { useWorkspaceUpdates } from "../workspace/workspace-update-provider";

type WorkspaceRole = "OWNER" | "ADMIN" | "MEMBER" | "VIEWER";
interface IncidentEvent {
  id: string;
  type: string;
  visibility: "PRIVATE" | "PUBLIC";
  text: string | null;
  sequence: number;
  createdAt: string;
}
interface IncidentDetail {
  id: string;
  monitorName: string;
  observedStartAt: string;
  detectedAt: string;
  acknowledgedAt: string | null;
  recoveryStartedAt: string | null;
  resolvedAt: string | null;
  events: IncidentEvent[];
}
function instant(value: string | null) {
  return value ? new Date(value).toLocaleString() : "Not reached";
}

export function IncidentSummary({
  workspaceId,
  incidentId,
}: {
  workspaceId: string;
  incidentId: string;
}) {
  const [incident, setIncident] = useState<IncidentDetail>();
  const [role, setRole] = useState<WorkspaceRole>();
  const [error, setError] = useState<string>();
  const [message, setMessage] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [publicText, setPublicText] = useState("");
  const [previewedText, setPreviewedText] = useState<string>();
  const [publishing, setPublishing] = useState(false);
  const load = useCallback(async () => {
    try {
      const [detail, workspace] = await Promise.all([
        apiRequest<IncidentDetail>(
          `/api/v1/workspaces/${workspaceId}/incidents/${incidentId}`,
        ),
        apiRequest<{ role: WorkspaceRole }>(
          `/api/v1/workspaces/${workspaceId}`,
        ),
      ]);
      setIncident(detail);
      setRole(workspace.role);
      setError(undefined);
    } catch (cause) {
      setError(
        cause instanceof ApiError
          ? cause.message
          : "Incident could not be loaded.",
      );
    }
  }, [incidentId, workspaceId]);
  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);
  useWorkspaceUpdates(["incidents"], load);

  async function acknowledge() {
    if (
      !globalThis.confirm(
        "Acknowledge ownership of this incident? This does not resolve the outage or claim recovery.",
      )
    )
      return;
    try {
      setBusy(true);
      setError(undefined);
      await apiRequest(
        `/api/v1/workspaces/${workspaceId}/incidents/${incidentId}/acknowledgments`,
        { method: "POST" },
      );
      setMessage(
        "Incident acknowledged. Recovery still requires scheduled observations.",
      );
      await load();
    } catch (cause) {
      setError(
        cause instanceof ApiError
          ? cause.message
          : "Incident could not be acknowledged.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function addUpdate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const text = String(new FormData(form).get("text")).trim();
    if (!text) return;
    try {
      setBusy(true);
      setError(undefined);
      await apiRequest(
        `/api/v1/workspaces/${workspaceId}/incidents/${incidentId}/updates`,
        { method: "POST", body: { text } },
      );
      form.reset();
      setMessage("Private incident update added.");
      await load();
    } catch (cause) {
      setError(
        cause instanceof ApiError
          ? cause.message
          : "Private update could not be added.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function previewPublicUpdate() {
    if (!publicText.trim()) return;
    try {
      setBusy(true);
      setError(undefined);
      const result = await apiRequest<{ text: string }>(
        `/api/v1/workspaces/${workspaceId}/incidents/${incidentId}/public-updates/preview`,
        { method: "POST", body: { text: publicText } },
      );
      setPreviewedText(result.text);
    } catch (cause) {
      setError(
        cause instanceof ApiError
          ? cause.message
          : "Public update could not be previewed.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function confirmPublishUpdate() {
    try {
      setPublishing(true);
      setError(undefined);
      await apiRequest(
        `/api/v1/workspaces/${workspaceId}/incidents/${incidentId}/public-updates`,
        { method: "POST", body: { text: publicText } },
      );
      setMessage(
        "Public update published to any status page showing this monitor.",
      );
      setPublicText("");
      setPreviewedText(undefined);
      await load();
    } catch (cause) {
      setError(
        cause instanceof ApiError
          ? cause.message
          : "Public update could not be published.",
      );
    } finally {
      setPublishing(false);
    }
  }

  if (!incident && !error) return <Feedback>Loading incident…</Feedback>;
  if (!incident) return <Feedback tone="error">{error}</Feedback>;
  const canManage = role !== "VIEWER";
  const canPublish = role === "OWNER" || role === "ADMIN";
  return (
    <div className="incident-detail-layout">
      {message && <Feedback tone="success">{message}</Feedback>}
      {error && <Feedback tone="error">{error}</Feedback>}
      <section>
        <div className="incident-detail-heading">
          <div>
            <p className="eyebrow">
              {incident.resolvedAt ? "Resolved incident" : "Active incident"}
            </p>
            <h2>{incident.monitorName}</h2>
          </div>
          {canManage && !incident.resolvedAt && !incident.acknowledgedAt && (
            <Button loading={busy} onClick={acknowledge}>
              Acknowledge incident
            </Button>
          )}
        </div>
        <p>
          Acknowledgment records human ownership only. PulseWatch resolves
          automatic incidents after the configured successful observations.
        </p>
        <dl className="incident-milestones">
          <div>
            <dt>First failure observed</dt>
            <dd>{instant(incident.observedStartAt)}</dd>
          </div>
          <div>
            <dt>Incident detected</dt>
            <dd>{instant(incident.detectedAt)}</dd>
          </div>
          <div>
            <dt>Acknowledged</dt>
            <dd>{instant(incident.acknowledgedAt)}</dd>
          </div>
          <div>
            <dt>Recovery observations began</dt>
            <dd>{instant(incident.recoveryStartedAt)}</dd>
          </div>
          <div>
            <dt>Recovery confirmed</dt>
            <dd>{instant(incident.resolvedAt)}</dd>
          </div>
        </dl>
      </section>
      <section aria-labelledby="incident-timeline">
        <h2 id="incident-timeline">Timeline</h2>
        {incident.events.length === 0 ? (
          <p>No timeline events are available.</p>
        ) : (
          <ol className="incident-timeline">
            {incident.events.map((item) => (
              <li
                key={item.id}
                className={
                  item.visibility === "PUBLIC"
                    ? "incident-event-public"
                    : "incident-event-private"
                }
              >
                <div>
                  <strong>{item.type.replaceAll("_", " ")}</strong>
                  <span className="incident-event-visibility">
                    {new Date(item.createdAt).toLocaleString()} ·{" "}
                    {item.visibility === "PRIVATE"
                      ? "Team only"
                      : "Published publicly"}
                  </span>
                </div>
                {item.text && <p>{item.text}</p>}
              </li>
            ))}
          </ol>
        )}
      </section>
      {canManage ? (
        <section>
          <h2>Add private team update</h2>
          <p>
            Private updates are visible only to authenticated workspace members
            and are not published to status pages.
          </p>
          <form className="incident-update-form" onSubmit={addUpdate}>
            <label htmlFor="incident-update">Update</label>
            <textarea
              id="incident-update"
              name="text"
              minLength={1}
              maxLength={2000}
              rows={4}
              required
              disabled={busy}
            />
            <Button type="submit" loading={busy}>
              Add private update
            </Button>
          </form>
        </section>
      ) : (
        <Feedback>
          Viewer access is read-only. A workspace member, admin, or owner can
          acknowledge and add private updates.
        </Feedback>
      )}
      {canPublish && (
        <section aria-labelledby="incident-public-update">
          <h2 id="incident-public-update">Publish a customer-facing update</h2>
          <p>
            Unlike the private team update above, this text becomes visible to
            anyone viewing a public status page that includes this monitor, with
            no sign-in required. Unpublishing that status page (from Status
            pages) immediately hides all of its incident history, including this
            update.
          </p>
          <label htmlFor="incident-public-update-text">
            Customer-facing update text
          </label>
          <textarea
            id="incident-public-update-text"
            value={publicText}
            onChange={(event) => {
              setPublicText(event.target.value);
              setPreviewedText(undefined);
            }}
            minLength={1}
            maxLength={2000}
            rows={4}
            disabled={busy || publishing}
          />
          {previewedText === undefined ? (
            <Button
              variant="secondary"
              loading={busy}
              disabled={!publicText.trim()}
              onClick={previewPublicUpdate}
            >
              Preview public update
            </Button>
          ) : (
            <div className="incident-public-preview">
              <p className="eyebrow">Exactly what visitors will see</p>
              <p>{previewedText}</p>
              <div className="incident-public-preview-actions">
                <Button loading={publishing} onClick={confirmPublishUpdate}>
                  Confirm and publish
                </Button>
                <Button
                  variant="secondary"
                  disabled={publishing}
                  onClick={() => setPreviewedText(undefined)}
                >
                  Edit text
                </Button>
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
