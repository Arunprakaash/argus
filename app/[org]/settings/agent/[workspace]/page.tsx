import { getAgentProfileSetting, getRecordingSource } from "@/lib/settings";
import { recordingSourceView } from "@/lib/recording-source";
import { PERMISSIONS } from "@/lib/permissions";
import { can, requireWorkspace } from "@/lib/tenancy";
import WorkspaceSettingsHead from "@/components/WorkspaceSettingsHead";
import AgentClient from "../AgentClient";

const TITLE = "Agent";
const SUB = "How Argus reads this workspace's agent, and where its call videos live. Each workspace has its own.";

export default async function AgentSettingsPage({ params }: { params: Promise<{ org: string; workspace: string }> }) {
  const { org, workspace } = await params;
  const { ws, access } = await requireWorkspace(org, workspace);
  const workspaces = access.workspaces.filter((w) => w.org.id === ws.org.id).map((w) => ({ slug: w.slug, name: w.name }));
  const head = <WorkspaceSettingsHead title={TITLE} sub={SUB} section="agent" orgSlug={ws.org.slug} current={ws.slug} workspaces={workspaces} />;

  // The recording source holds credentials: only workspace admins see this page's contents.
  if (!can(ws, PERMISSIONS.workspaceManage)) {
    return (
      <div className="content set">
        {head}
        <div className="empty">Only workspace admins can manage {ws.name}&apos;s agent settings.</div>
      </div>
    );
  }

  const [{ preset, profile }, recording] = await Promise.all([getAgentProfileSetting(ws.id), getRecordingSource(ws.id)]);
  return (
    <div className="content set">
      {head}
      <AgentClient workspaceId={ws.id} preset={preset} profile={profile} recording={recordingSourceView(recording)} />
    </div>
  );
}
