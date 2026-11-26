import { SensitiveSettings } from "../../../../components/workspace/sensitive-settings";

export default async function SettingsPage({
  params,
}: {
  params: Promise<{ workspaceId: string }>;
}) {
  const { workspaceId } = await params;
  return (
    <main>
      <p className="eyebrow">Workspace settings</p>
      <h1>Sensitive settings</h1>
      <SensitiveSettings workspaceId={workspaceId} />
    </main>
  );
}
