import { MonitorConfigurationEditor } from "../../../../../../components/monitors/monitor-configuration-editor";

export default async function EditMonitorPage({
  params,
}: {
  params: Promise<{ workspaceId: string; monitorId: string }>;
}) {
  const { workspaceId, monitorId } = await params;
  return (
    <main>
      <p className="eyebrow">Monitor settings</p>
      <h1>Edit monitor</h1>
      <MonitorConfigurationEditor
        workspaceId={workspaceId}
        monitorId={monitorId}
      />
    </main>
  );
}
