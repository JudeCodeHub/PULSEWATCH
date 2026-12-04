import { IncidentList } from "../../../../components/incidents/incident-list";

export default async function IncidentsPage({
  params,
}: {
  params: Promise<{ workspaceId: string }>;
}) {
  const { workspaceId } = await params;
  return (
    <main>
      <p className="eyebrow">Incident management</p>
      <h1>Incidents</h1>
      <p className="intro">
        Review detected outages, recovery confirmation, and persisted incident
        history.
      </p>
      <IncidentList workspaceId={workspaceId} />
    </main>
  );
}
