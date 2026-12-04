"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

type UpdateResource = "monitors" | "incidents";
type Listener = () => void;
interface UpdateContextValue {
  connected: boolean;
  visible: boolean;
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
  const [connected, setConnected] = useState(false);
  const [visible, setVisible] = useState(true);
  const subscribe = useCallback(
    (resources: readonly UpdateResource[], listener: Listener) => {
      for (const resource of resources)
        listeners.current[resource].add(listener);
      return () => {
        for (const resource of resources)
          listeners.current[resource].delete(listener);
      };
    },
    [],
  );
  const context = useMemo<UpdateContextValue>(
    () => ({ connected, visible, subscribe }),
    [connected, subscribe, visible],
  );

  useEffect(() => {
    const visibilityChanged = () => {
      const nextVisible = document.visibilityState === "visible";
      setVisible(nextVisible);
      if (!nextVisible) setConnected(false);
    };
    document.addEventListener("visibilitychange", visibilityChanged);
    void Promise.resolve().then(visibilityChanged);
    return () =>
      document.removeEventListener("visibilitychange", visibilityChanged);
  }, []);

  useEffect(() => {
    if (!visible) return;
    void Promise.resolve().then(() => setConnected(false));
    const source = new EventSource(
      `/api/v1/workspaces/${workspaceId}/updates`,
      { withCredentials: true },
    );
    const refreshAll = () => {
      setConnected(true);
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
    const disconnected = () => setConnected(false);
    source.addEventListener("ready", refreshAll);
    source.addEventListener("update", update);
    source.addEventListener("error", disconnected);
    return () => {
      source.removeEventListener("ready", refreshAll);
      source.removeEventListener("update", update);
      source.removeEventListener("error", disconnected);
      source.close();
    };
  }, [visible, workspaceId]);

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
  useEffect(() => {
    if (!context || context.connected || !context.visible) return;
    void Promise.resolve().then(() => listenerRef.current());
    const fallback = globalThis.setInterval(
      () => listenerRef.current(),
      15_000,
    );
    return () => globalThis.clearInterval(fallback);
  }, [context]);
}
