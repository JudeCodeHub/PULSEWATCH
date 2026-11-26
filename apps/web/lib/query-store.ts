export type QueryKey = readonly (string | number | boolean)[];

export const apiKeys = {
  session: ["session"] as const,
  workspace: (workspaceId: string) => ["workspace", workspaceId] as const,
  members: (workspaceId: string) =>
    ["workspace", workspaceId, "members"] as const,
  monitors: (workspaceId: string) =>
    ["workspace", workspaceId, "monitors"] as const,
  incidents: (workspaceId: string) =>
    ["workspace", workspaceId, "incidents"] as const,
};

interface CachedQuery<T> {
  value?: T;
  updatedAt?: number;
  promise?: Promise<T>;
  controller?: AbortController;
}

export class QueryStore {
  private readonly queries = new Map<string, CachedQuery<unknown>>();

  async fetch<T>(
    key: QueryKey,
    loader: (signal: AbortSignal) => Promise<T>,
    options: { staleMs?: number; signal?: AbortSignal } = {},
  ): Promise<T> {
    const serialized = JSON.stringify(key);
    const existing = this.queries.get(serialized) as CachedQuery<T> | undefined;
    const staleMs = options.staleMs ?? 0;
    if (existing?.updatedAt && Date.now() - existing.updatedAt <= staleMs) {
      return existing.value as T;
    }
    if (existing?.promise) return existing.promise;

    const controller = new AbortController();
    const signal = options.signal
      ? AbortSignal.any([controller.signal, options.signal])
      : controller.signal;
    const entry: CachedQuery<T> = { controller };
    entry.promise = loader(signal)
      .then((value) => {
        entry.value = value;
        entry.updatedAt = Date.now();
        return value;
      })
      .finally(() => {
        delete entry.promise;
        delete entry.controller;
      });
    this.queries.set(serialized, entry);
    return entry.promise;
  }

  clear(prefix: QueryKey = []): void {
    for (const [serialized, entry] of this.queries) {
      const key = JSON.parse(serialized) as QueryKey;
      if (prefix.every((part, index) => key[index] === part)) {
        entry.controller?.abort();
        this.queries.delete(serialized);
      }
    }
  }
}

export const queryStore = new QueryStore();
