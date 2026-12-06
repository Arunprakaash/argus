import WorkspaceSettingsIndex from "@/components/WorkspaceSettingsIndex";

export default async function IntegrationsIndex({ params }: { params: Promise<{ org: string }> }) {
  return <WorkspaceSettingsIndex orgSlug={(await params).org} section="integrations" title="Integrations" />;
}
