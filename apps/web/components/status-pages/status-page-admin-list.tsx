"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ApiError, apiRequest } from "../../lib/api-client";
import { Button, Feedback, Field } from "../ui";
import { StatusPageComponentsEditor } from "./status-page-components-editor";
import { StatusPagePublishPreview } from "./status-page-publish-preview";

const STATUS_PAGE_QUOTA = 3;
const STATUS_PAGE_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;

interface Monitor {
  id: string;
  name: string;
}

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

interface Draft {
  title: string;
  description: string;
  slug: string;
}

const emptyDraft: Draft = { title: "", description: "", slug: "" };

function errorMessage(cause: unknown, fallback: string) {
  return cause instanceof ApiError || cause instanceof Error
    ? cause.message
    : fallback;
}

export function StatusPageAdminList({ workspaceId }: { workspaceId: string }) {
  const [pages, setPages] = useState<StatusPage[]>();
  const [monitors, setMonitors] = useState<Monitor[]>([]);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [editingId, setEditingId] = useState<string>();
  const [expandedId, setExpandedId] = useState<string>();
  const [previewingId, setPreviewingId] = useState<string>();
  const [fieldErrors, setFieldErrors] = useState<
    Partial<Record<keyof Draft, string>>
  >({});
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState<string>();
  const [message, setMessage] = useState<string>();
  const [error, setError] = useState<string>();

  const base = `/api/v1/workspaces/${workspaceId}/status-pages` as const;

  const load = useCallback(async () => {
    try {
      const [items, monitorPage] = await Promise.all([
        apiRequest<StatusPage[]>(base),
        apiRequest<{ items: Monitor[] }>(
          `/api/v1/workspaces/${workspaceId}/monitors?limit=100`,
        ),
      ]);
      setPages(items);
      setMonitors(monitorPage.items);
      setError(undefined);
    } catch (cause) {
      setError(errorMessage(cause, "Status pages could not be loaded."));
    }
  }, [base, workspaceId]);

  useEffect(() => void Promise.resolve().then(load), [load]);

  function beginCreate() {
    setEditingId(undefined);
    setDraft(emptyDraft);
    setFieldErrors({});
  }

  function beginEdit(page: StatusPage) {
    setEditingId(page.id);
    setDraft({
      title: page.title,
      description: page.description,
      slug: page.slug,
    });
    setFieldErrors({});
    setMessage(undefined);
    setError(undefined);
  }

  function validate(): boolean {
    const errors: Partial<Record<keyof Draft, string>> = {};
    const title = draft.title.trim();
    if (!title) errors.title = "Title is required.";
    else if (title.length > 100)
      errors.title = "Title must be 100 characters or fewer.";
    if (draft.description.length > 2000)
      errors.description = "Description must be 2000 characters or fewer.";
    const slug = draft.slug.trim().toLowerCase();
    if (!slug) errors.slug = "Slug is required.";
    else if (slug.length > 63)
      errors.slug = "Slug must be 63 characters or fewer.";
    else if (!STATUS_PAGE_SLUG_PATTERN.test(slug))
      errors.slug =
        "Use lowercase letters and numbers, with single hyphens between words.";
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!validate()) return;
    if (!editingId && (pages?.length ?? 0) >= STATUS_PAGE_QUOTA) {
      setError(
        `A workspace can have at most ${STATUS_PAGE_QUOTA} status pages.`,
      );
      return;
    }
    const current = editingId
      ? pages?.find((page) => page.id === editingId)
      : undefined;
    try {
      setSaving(true);
      setError(undefined);
      const body = {
        title: draft.title.trim(),
        description: draft.description.trim(),
        slug: draft.slug.trim().toLowerCase(),
      };
      if (editingId && current) {
        await apiRequest(`${base}/${editingId}`, {
          method: "PATCH",
          headers: { "If-Match": `"${current.version}"` },
          body,
        });
      } else {
        await apiRequest(base, { method: "POST", body });
      }
      setMessage(editingId ? "Status page updated." : "Status page created.");
      beginCreate();
      await load();
    } catch (cause) {
      if (
        cause instanceof ApiError &&
        cause.code === "STATUS_PAGE_SLUG_CONFLICT"
      ) {
        setFieldErrors((current) => ({
          ...current,
          slug: "That slug is already in use.",
        }));
      } else if (
        cause instanceof ApiError &&
        cause.code === "STATUS_PAGE_VERSION_CONFLICT"
      ) {
        setError("This status page changed elsewhere; reload before editing.");
      } else {
        setError(errorMessage(cause, "Status page could not be saved."));
      }
      // Draft values are intentionally left in place so the admin does not
      // have to retype the title/description/slug after a conflict.
    } finally {
      setSaving(false);
    }
  }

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
      if (editingId === page.id) beginCreate();
      await load();
    } catch (cause) {
      setError(errorMessage(cause, "Status page could not be deleted."));
    } finally {
      setBusy(undefined);
    }
  }

  if (!pages && !error) return <Feedback>Loading status pages…</Feedback>;

  const quotaReached = (pages?.length ?? 0) >= STATUS_PAGE_QUOTA;

  return (
    <div className="status-page-layout">
      {message && <Feedback tone="success">{message}</Feedback>}
      {error && <Feedback tone="error">{error}</Feedback>}

      <p>
        {pages?.length ?? 0} of {STATUS_PAGE_QUOTA} status pages used.
      </p>

      <section
        className="status-page-card"
        aria-labelledby="status-page-form-heading"
      >
        <h2 id="status-page-form-heading">
          {editingId ? "Edit status page" : "Create status page"}
        </h2>
        {!editingId && quotaReached ? (
          <Feedback>
            The workspace quota of {STATUS_PAGE_QUOTA} status pages is reached.
            Delete a page to create another.
          </Feedback>
        ) : (
          <form className="status-page-form" onSubmit={save}>
            <Field
              label="Title"
              maxLength={100}
              required
              value={draft.title}
              onChange={(event) =>
                setDraft((value) => ({ ...value, title: event.target.value }))
              }
              error={fieldErrors.title}
            />
            <label>
              Public-safe description
              <textarea
                maxLength={2000}
                value={draft.description}
                onChange={(event) =>
                  setDraft((value) => ({
                    ...value,
                    description: event.target.value,
                  }))
                }
              />
              {fieldErrors.description && (
                <span className="ui-field__error" role="alert">
                  {fieldErrors.description}
                </span>
              )}
            </label>
            <Field
              label="Slug"
              maxLength={63}
              required
              value={draft.slug}
              onChange={(event) =>
                setDraft((value) => ({ ...value, slug: event.target.value }))
              }
              hint="Lowercase letters, numbers, and single hyphens. Appears in the public URL."
              error={fieldErrors.slug}
            />
            <div className="status-page-actions">
              <Button type="submit" loading={saving}>
                {editingId ? "Save changes" : "Create status page"}
              </Button>
              {editingId && (
                <Button variant="secondary" onClick={beginCreate}>
                  Cancel
                </Button>
              )}
            </div>
          </form>
        )}
      </section>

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
                    <Button
                      variant="secondary"
                      disabled={busy === page.id}
                      onClick={() => beginEdit(page)}
                    >
                      Edit
                    </Button>
                    <Button
                      variant="secondary"
                      disabled={busy === page.id}
                      aria-expanded={expandedId === page.id}
                      onClick={() =>
                        setExpandedId((current) =>
                          current === page.id ? undefined : page.id,
                        )
                      }
                    >
                      {expandedId === page.id
                        ? "Hide components"
                        : "Components"}
                    </Button>
                    <Button
                      variant="secondary"
                      disabled={busy === page.id}
                      onClick={() => setPreviewingId(page.id)}
                    >
                      {published ? "Preview" : "Preview & publish"}
                    </Button>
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
                {expandedId === page.id && (
                  <StatusPageComponentsEditor
                    workspaceId={workspaceId}
                    page={page}
                    monitors={monitors}
                    onSaved={async () => {
                      setMessage("Status page components updated.");
                      setError(undefined);
                      await load();
                    }}
                  />
                )}
                {previewingId === page.id && (
                  <StatusPagePublishPreview
                    workspaceId={workspaceId}
                    page={page}
                    open
                    onOpenChange={(nextOpen) => {
                      if (!nextOpen) setPreviewingId(undefined);
                    }}
                    onPublished={async () => {
                      setMessage(`“${page.title}” is now published.`);
                      setError(undefined);
                      await load();
                    }}
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
