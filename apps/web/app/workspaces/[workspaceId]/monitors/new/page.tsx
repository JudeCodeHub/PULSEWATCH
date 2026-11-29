import { MonitorCreationForm } from "../../../../../components/monitors/monitor-creation-form";

export default async function NewMonitorPage({
  params,
}: {
  params: Promise<{ workspaceId: string }>;
}) {
  const { workspaceId } = await params;
  return (
    <main>
      <p className="eyebrow">Monitoring</p>
      <h1>Create monitor</h1>
      <p className="intro">
        Configure the request, verify it safely, then start scheduled
        monitoring.
      </p>
      <MonitorCreationForm workspaceId={workspaceId} />
    </main>
  );
}
