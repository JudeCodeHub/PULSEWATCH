import { WorkspaceDashboard } from "../../../components/dashboard/workspace-dashboard";

export default async function WorkspacePage({
  params,
}: {
  params: Promise<{ workspaceId: string }>;
}) {
  const { workspaceId } = await params;
  return (
    <main>
      <p className="eyebrow">Workspace overview</p>
      <h1>Dashboard</h1>
      <WorkspaceDashboard workspaceId={workspaceId} />
    </main>
  );
}
