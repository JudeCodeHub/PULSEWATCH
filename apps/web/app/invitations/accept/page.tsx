import { InvitationAcceptance } from "../../../components/workspace/invitation-acceptance";

export default async function AcceptInvitationPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string | string[] }>;
}) {
  const value = (await searchParams).token;
  return (
    <main className="auth-page">
      <div className="auth-card">
        <p className="eyebrow">Workspace invitation</p>
        <h1>Join workspace</h1>
        <InvitationAcceptance token={Array.isArray(value) ? value[0] : value} />
      </div>
    </main>
  );
}
