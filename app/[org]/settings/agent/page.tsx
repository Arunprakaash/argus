import WorkspaceSettingsIndex from "@/components/WorkspaceSettingsIndex";

export default async function AgentIndex({ params }: { params: Promise<{ org: string }> }) {
  return <WorkspaceSettingsIndex orgSlug={(await params).org} section="agent" title="Agent" />;
}
