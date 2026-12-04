"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { PRODUCT_NAME } from "@pulsewatch/config";
import { SignOutButton } from "./auth/sign-out-button";
import { MonitoringDelayBanner } from "./monitoring-delay-banner";
import { WorkspaceSwitcher } from "./workspace/workspace-switcher";

export type WorkspaceRole = "OWNER" | "ADMIN" | "MEMBER" | "VIEWER";

export interface ActiveWorkspace {
  id: string;
  name: string;
  role: WorkspaceRole;
}

const navigation: Array<{
  segment: string;
  label: string;
  roles?: WorkspaceRole[];
}> = [
  { segment: "", label: "Overview" },
  { segment: "monitors", label: "Monitors" },
  { segment: "incidents", label: "Incidents" },
  { segment: "maintenance", label: "Maintenance" },
  {
    segment: "alert-destinations",
    label: "Alert destinations",
    roles: ["OWNER", "ADMIN"],
  },
  {
    segment: "status-pages",
    label: "Status pages",
    roles: ["OWNER", "ADMIN"],
  },
  { segment: "members", label: "Team" },
  {
    segment: "audit-log",
    label: "Audit log",
    roles: ["OWNER", "ADMIN"],
  },
  { segment: "settings", label: "Settings", roles: ["OWNER", "ADMIN"] },
];

function WorkspaceNavigation({ workspace }: { workspace: ActiveWorkspace }) {
  const pathname = usePathname();
  const base = `/workspaces/${workspace.id}`;

  return (
    <nav aria-label="Workspace navigation" className="app-nav">
      {navigation
        .filter((item) => !item.roles || item.roles.includes(workspace.role))
        .map((item) => {
          const href = item.segment ? `${base}/${item.segment}` : base;
          const active =
            item.segment === ""
              ? pathname === href
              : pathname === href || pathname.startsWith(`${href}/`);
          return (
            <Link
              key={item.label}
              href={href}
              aria-current={active ? "page" : undefined}
            >
              {item.label}
            </Link>
          );
        })}
    </nav>
  );
}

export function AppShell({
  workspace,
  workspaces = [workspace],
  children,
}: {
  workspace: ActiveWorkspace;
  workspaces?: ActiveWorkspace[];
  children: ReactNode;
}) {
  const canCreateMonitor = workspace.role !== "VIEWER";

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">
        Skip to main content
      </a>
      <header className="app-header">
        <Link href="/" className="app-brand">
          {PRODUCT_NAME}
        </Link>
        <WorkspaceSwitcher active={workspace} workspaces={workspaces} />
        {canCreateMonitor && (
          <Link
            className="ui-button ui-button--primary app-create"
            href={`/workspaces/${workspace.id}/monitors/new`}
          >
            New monitor
          </Link>
        )}
        <SignOutButton />
        <details className="mobile-navigation">
          <summary>Menu</summary>
          <div className="mobile-navigation__panel">
            <WorkspaceNavigation workspace={workspace} />
            <SignOutButton />
          </div>
        </details>
      </header>
      <aside className="app-sidebar">
        <WorkspaceNavigation workspace={workspace} />
      </aside>
      <main id="main-content" className="app-content" tabIndex={-1}>
        <MonitoringDelayBanner />
        {children}
      </main>
    </div>
  );
}
