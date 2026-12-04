import { AuditLogViewer } from "../../../../components/audit/audit-log-viewer";

export default async function AuditLogPage({
  params,
}: {
  params: Promise<{ workspaceId: string }>;
}) {
  const { workspaceId } = await params;
  return (
    <main>
      <p className="eyebrow">Accountability</p>
      <h1>Audit log</h1>
      <AuditLogViewer workspaceId={workspaceId} />
    </main>
  );
}
