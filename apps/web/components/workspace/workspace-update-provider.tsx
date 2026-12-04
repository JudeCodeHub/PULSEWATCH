"use client";

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  type ReactNode,
} from "react";

type UpdateResource = "monitors" | "incidents";
type Listener = () => void;
interface UpdateContextValue {
  subscribe(
    resources: readonly UpdateResource[],
    listener: Listener,
  ): () => void;
}
const UpdateContext = createContext<UpdateContextValue | null>(null);

export function WorkspaceUpdateProvider({
  workspaceId,
  children,
}: {
  workspaceId: string;
  children: ReactNode;
}) {
  const listeners = useRef<Record<UpdateResource, Set<Listener>>>({
    monitors: new Set(),
    incidents: new Set(),
  });
  const context = useMemo<UpdateContextValue>(
    () => ({
      subscribe(resources, listener) {
        for (const resource of resources)
          listeners.current[resource].add(listener);
        return () => {
          for (const resource of resources)
            listeners.current[resource].delete(listener);
        };
      },
    }),
    [],
  );

  useEffect(() => {
    const source = new EventSource(
      `/api/v1/workspaces/${workspaceId}/updates`,
      { withCredentials: true },
    );
    const refreshAll = () => {
      const unique = new Set([
        ...listeners.current.monitors,
        ...listeners.current.incidents,
      ]);
      for (const listener of unique) listener();
    };
    const update = (event: Event) => {
      try {
        const value: unknown = JSON.parse((event as MessageEvent<string>).data);
        if (
          value &&
          typeof value === "object" &&
          "resource" in value &&
          (value.resource === "monitors" || value.resource === "incidents")
        ) {
          for (const listener of listeners.current[value.resource]) listener();
        }
      } catch {
        // Invalid hints are ignored; reconnect and polling refresh canonical state.
      }
    };
    source.addEventListener("ready", refreshAll);
    source.addEventListener("update", update);
    return () => {
      source.removeEventListener("ready", refreshAll);
      source.removeEventListener("update", update);
      source.close();
    };
  }, [workspaceId]);

  return (
    <UpdateContext.Provider value={context}>{children}</UpdateContext.Provider>
  );
}

export function useWorkspaceUpdates(
  resources: readonly UpdateResource[],
  listener: Listener,
) {
  const context = useContext(UpdateContext);
  const listenerRef = useRef(listener);
  useEffect(() => {
    listenerRef.current = listener;
  }, [listener]);
  const resourceKey = resources.join(",");
  useEffect(() => {
    if (!context) return;
    const selected = resourceKey.split(",") as UpdateResource[];
    return context.subscribe(selected, () => listenerRef.current());
  }, [context, resourceKey]);
}
