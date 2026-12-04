import { StatusPageAdminList } from "../../../../components/status-pages/status-page-admin-list";

export default async function StatusPagesPage({
  params,
}: {
  params: Promise<{ workspaceId: string }>;
}) {
  const { workspaceId } = await params;
  return (
    <main>
      <p className="eyebrow">Customer communication</p>
      <h1>Status pages</h1>
      <StatusPageAdminList workspaceId={workspaceId} />
    </main>
  );
}
