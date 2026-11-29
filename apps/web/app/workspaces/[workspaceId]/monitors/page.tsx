import { MonitorTable } from "../../../../components/monitors/monitor-table";

export default async function MonitorsPage({
  params,
}: {
  params: Promise<{ workspaceId: string }>;
}) {
  const { workspaceId } = await params;
  return (
    <main>
      <p className="eyebrow">Monitoring</p>
      <h1>Monitors</h1>
      <MonitorTable workspaceId={workspaceId} />
    </main>
  );
}
