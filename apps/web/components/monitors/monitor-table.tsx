"use client";

import Link from "next/link";
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from "react";
import { ApiError, apiRequest } from "../../lib/api-client";
import { Button, Feedback, Field } from "../ui";
import { useWorkspaceUpdates } from "../workspace/workspace-update-provider";

interface MonitorRow {
  id: string;
  name: string;
  url: string;
  method: string;
  intervalSeconds: number;
  tags: string[];
  enabled: boolean;
  state: { health: string; lastResultAt: string | null } | null;
}
interface MonitorPage {
  items: MonitorRow[];
  nextCursor: string | null;
}
const pageCache = new Map<string, MonitorPage>();

export function monitorPageCacheKey(workspaceId: string, query: string) {
  return `workspace:${workspaceId}:monitors:${query}`;
}

export function invalidateMonitorPageCache(workspaceId: string) {
  const prefix = `workspace:${workspaceId}:monitors:`;
  for (const key of pageCache.keys()) {
    if (key.startsWith(prefix)) pageCache.delete(key);
  }
}

export function MonitorTable({ workspaceId }: { workspaceId: string }) {
  const [search, setSearch] = useState("");
  const [tags, setTags] = useState("");
  const [health, setHealth] = useState("");
  const [sort, setSort] = useState("name");
  const [direction, setDirection] = useState("asc");
  const [filters, setFilters] = useState({ search: "", tags: "" });
  const [cursor, setCursor] = useState<string>();
  const [history, setHistory] = useState<Array<string | undefined>>([]);
  const [page, setPage] = useState<MonitorPage>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();
  const [reload, setReload] = useState(0);

  const query = useMemo(() => {
    const params = new URLSearchParams({ sort, direction, limit: "25" });
    if (filters.search) params.set("search", filters.search);
    if (filters.tags) params.set("tags", filters.tags);
    if (health) params.set("health", health);
    if (cursor) params.set("cursor", cursor);
    return params.toString();
  }, [cursor, direction, filters, health, sort]);
  const refresh = useCallback(() => {
    invalidateMonitorPageCache(workspaceId);
    setReload((value) => value + 1);
  }, [workspaceId]);
  useWorkspaceUpdates(["monitors"], refresh);

  useEffect(() => {
    const key = monitorPageCacheKey(workspaceId, query);
    let active = true;
    void Promise.resolve().then(() => {
      const cached = pageCache.get(key);
      if (cached && reload === 0) {
        if (active) {
          setPage(cached);
          setLoading(false);
          setError(undefined);
        }
        return;
      }
      if (active) {
        setLoading(true);
        setError(undefined);
      }
      void apiRequest<MonitorPage>(
        `/api/v1/workspaces/${workspaceId}/monitors?${query}`,
      )
        .then((result) => {
          if (active) {
            pageCache.set(key, result);
            setPage(result);
          }
        })
        .catch((cause) => {
          if (active)
            setError(
              cause instanceof ApiError
                ? cause.message
                : "Monitors could not be loaded.",
            );
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    });
    return () => {
      active = false;
    };
  }, [query, reload, workspaceId]);

  function resetPage() {
    setCursor(undefined);
    setHistory([]);
  }
  function applyFilters(event: FormEvent) {
    event.preventDefault();
    resetPage();
    setFilters({
      search: search.trim(),
      tags: tags
        .split(",")
        .map((tag) => tag.trim())
        .filter(Boolean)
        .join(","),
    });
  }

  return (
    <div className="monitor-table-layout">
      <form className="monitor-filters" onSubmit={applyFilters}>
        <Field
          label="Search names"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          maxLength={100}
        />
        <Field
          label="Required tags"
          value={tags}
          onChange={(event) => setTags(event.target.value)}
          hint="Comma-separated tags"
        />
        <label>
          Health
          <select
            value={health}
            onChange={(event) => {
              setHealth(event.target.value);
              resetPage();
            }}
          >
            <option value="">All states</option>
            {[
              "HEALTHY",
              "DOWN",
              "UNKNOWN",
              "PAUSED",
              "PENDING",
              "SUSPECTED_FAILURE",
              "RECOVERING",
            ].map((value) => (
              <option key={value}>{value}</option>
            ))}
          </select>
        </label>
        <label>
          Sort by
          <select
            value={sort}
            onChange={(event) => {
              setSort(event.target.value);
              resetPage();
            }}
          >
            <option value="name">Name</option>
            <option value="health">Health</option>
            <option value="updatedAt">Recently updated</option>
          </select>
        </label>
        <label>
          Direction
          <select
            value={direction}
            onChange={(event) => {
              setDirection(event.target.value);
              resetPage();
            }}
          >
            <option value="asc">Ascending</option>
            <option value="desc">Descending</option>
          </select>
        </label>
        <Button type="submit">Apply filters</Button>
      </form>
      {loading && <Feedback>Loading monitors…</Feedback>}
      {error && (
        <Feedback tone="error">
          {error}{" "}
          <Button
            variant="secondary"
            onClick={() => setReload((value) => value + 1)}
          >
            Try again
          </Button>
        </Feedback>
      )}
      {!loading && !error && page?.items.length === 0 && (
        <Feedback>No monitors match these filters.</Feedback>
      )}
      {!loading && !error && page && page.items.length > 0 && (
        <div className="monitor-table-scroll">
          <table className="monitor-table">
            <thead>
              <tr>
                <th scope="col">Monitor</th>
                <th scope="col">Health</th>
                <th scope="col">Schedule</th>
                <th scope="col">Tags</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {page.items.map((monitor) => (
                <tr key={monitor.id}>
                  <th scope="row">
                    <strong>{monitor.name}</strong>
                    <small>
                      {monitor.method} {monitor.url}
                    </small>
                  </th>
                  <td>
                    <span
                      className={`monitor-health monitor-health--${(monitor.state?.health ?? "UNKNOWN").toLowerCase()}`}
                    >
                      {monitor.state?.health ?? "UNKNOWN"}
                    </span>
                  </td>
                  <td>
                    {monitor.enabled
                      ? `Every ${monitor.intervalSeconds / 60} min`
                      : "Paused"}
                  </td>
                  <td>{monitor.tags.length ? monitor.tags.join(", ") : "—"}</td>
                  <td>
                    <Link
                      href={`/workspaces/${workspaceId}/monitors/${monitor.id}/edit`}
                    >
                      Edit
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {!loading && !error && page && (
        <nav className="monitor-pagination" aria-label="Monitor pages">
          <Button
            variant="secondary"
            disabled={!history.length}
            onClick={() => {
              const previous = history.at(-1);
              setHistory((items) => items.slice(0, -1));
              setCursor(previous);
            }}
          >
            Previous
          </Button>
          <Button
            variant="secondary"
            disabled={!page.nextCursor}
            onClick={() => {
              setHistory((items) => [...items, cursor]);
              setCursor(page.nextCursor ?? undefined);
            }}
          >
            Next
          </Button>
        </nav>
      )}
    </div>
  );
}
