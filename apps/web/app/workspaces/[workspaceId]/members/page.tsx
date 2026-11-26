import { MembershipManager } from "../../../../components/workspace/membership-manager";

export default async function MembersPage({
  params,
}: {
  params: Promise<{ workspaceId: string }>;
}) {
  const { workspaceId } = await params;
  return (
    <main>
      <p className="eyebrow">Workspace team</p>
      <h1>Members</h1>
      <MembershipManager workspaceId={workspaceId} />
    </main>
  );
}
