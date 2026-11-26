"use client";

import { useRouter } from "next/navigation";
import { queryStore } from "../../lib/query-store";
import type { ActiveWorkspace } from "../app-shell";

export function WorkspaceSwitcher({
  active,
  workspaces,
}: {
  active: ActiveWorkspace;
  workspaces: ActiveWorkspace[];
}) {
  const router = useRouter();
  if (workspaces.length < 2) {
    return (
      <div className="workspace-context" aria-label="Active workspace">
        <strong>{active.name}</strong>
        <span>{active.role.toLowerCase()}</span>
      </div>
    );
  }
  return (
    <div className="workspace-context">
      <label className="sr-only" htmlFor="workspace-switcher">
        Active workspace
      </label>
      <select
        id="workspace-switcher"
        value={active.id}
        onChange={(event) => {
          queryStore.clear(["workspace", active.id]);
          router.push(`/workspaces/${event.currentTarget.value}`);
        }}
      >
        {workspaces.map((workspace) => (
          <option key={workspace.id} value={workspace.id}>
            {workspace.name}
          </option>
        ))}
      </select>
      <span>{active.role.toLowerCase()}</span>
    </div>
  );
}
