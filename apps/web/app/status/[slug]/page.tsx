import { PublicStatusPage } from "../../../components/status-pages/public-status-page";

export default async function PublicStatusPageRoute({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  return <PublicStatusPage slug={slug} />;
}
