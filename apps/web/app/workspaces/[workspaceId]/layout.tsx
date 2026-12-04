import type { ReactNode } from "react";
import { WorkspaceUpdateProvider } from "../../../components/workspace/workspace-update-provider";

export default async function WorkspaceLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ workspaceId: string }>;
}) {
  const { workspaceId } = await params;
  return (
    <WorkspaceUpdateProvider workspaceId={workspaceId}>
      {children}
    </WorkspaceUpdateProvider>
  );
}
