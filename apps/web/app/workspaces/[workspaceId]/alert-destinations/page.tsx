import { AlertDestinationManager } from "../../../../components/alerts/alert-destination-manager";
import { DeliveryHistory } from "../../../../components/alerts/delivery-history";

export default async function AlertDestinationsPage({
  params,
}: {
  params: Promise<{ workspaceId: string }>;
}) {
  const { workspaceId } = await params;
  return (
    <main>
      <p className="eyebrow">Incident notifications</p>
      <h1>Alert destinations</h1>
      <p>
        Configure verified recipients, webhook endpoints, and the incident
        transitions each destination receives.
      </p>
      <AlertDestinationManager workspaceId={workspaceId} />
      <DeliveryHistory workspaceId={workspaceId} />
    </main>
  );
}
