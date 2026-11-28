import { MaintenanceManager } from "../../../../components/maintenance/maintenance-manager";

export default async function MaintenancePage({
  params,
}: {
  params: Promise<{ workspaceId: string }>;
}) {
  const { workspaceId } = await params;
  return (
    <main>
      <p className="eyebrow">Scheduled operations</p>
      <h1>Maintenance windows</h1>
      <MaintenanceManager workspaceId={workspaceId} />
    </main>
  );
}
