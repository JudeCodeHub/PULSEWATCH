import { IncidentSummary } from "../../../../../components/incidents/incident-summary";

export default async function IncidentPage({
  params,
}: {
  params: Promise<{ workspaceId: string; incidentId: string }>;
}) {
  const { workspaceId, incidentId } = await params;
  return (
    <main>
      <p className="eyebrow">Incident detail</p>
      <h1>Incident</h1>
      <IncidentSummary workspaceId={workspaceId} incidentId={incidentId} />
    </main>
  );
}
