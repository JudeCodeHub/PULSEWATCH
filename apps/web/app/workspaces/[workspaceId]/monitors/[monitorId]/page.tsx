import { MonitorDetailSummary } from "../../../../../components/monitors/monitor-detail-summary";
import { AvailabilityOverview } from "../../../../../components/monitors/availability-overview";
import { MonitorObservations } from "../../../../../components/monitors/monitor-observations";
import { MonitorLifecycleControls } from "../../../../../components/monitors/monitor-lifecycle-controls";

export default async function MonitorDetailPage({
  params,
}: {
  params: Promise<{ workspaceId: string; monitorId: string }>;
}) {
  const { workspaceId, monitorId } = await params;
  return (
    <main>
      <p className="eyebrow">Monitor detail</p>
      <h1>Monitor</h1>
      <MonitorDetailSummary workspaceId={workspaceId} monitorId={monitorId} />
      <AvailabilityOverview workspaceId={workspaceId} monitorId={monitorId} />
      <MonitorObservations workspaceId={workspaceId} monitorId={monitorId} />
      <MonitorLifecycleControls
        workspaceId={workspaceId}
        monitorId={monitorId}
      />
    </main>
  );
}
