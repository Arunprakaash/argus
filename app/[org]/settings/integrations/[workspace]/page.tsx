import {
  getEmailSettings,
  getGenericWebhookSettings,
  getLiveKitSettings,
  getSemanticSearchSettings,
  getSlackSettings,
  getAgentProfile,
} from "@/lib/settings";
import { listApiKeys } from "@/lib/api-key";
import { notifyEventsFor } from "@/lib/integration-types";
import { getPriceCatalog } from "@/lib/pricing";
import { PERMISSIONS } from "@/lib/permissions";
import { can, requireWorkspace } from "@/lib/tenancy";
import { WorkspaceProvider } from "@/components/workspace-context";
import IntegrationsClient, { IntegrationsHead } from "../IntegrationsClient";

export default async function IntegrationsPage({ params }: { params: Promise<{ org: string; workspace: string }> }) {
  const { org, workspace } = await params;
  const { ws, access } = await requireWorkspace(org, workspace);
  // The picker lists this org's workspaces you're in.
  const workspaces = access.workspaces.filter((w) => w.org.id === ws.org.id).map((w) => ({ slug: w.slug, name: w.name }));

  // Webhook URLs and keys are secrets: only workspace admins see this page's contents.
  if (!can(ws, PERMISSIONS.workspaceManage)) {
    return (
      <div className="content set">
        <IntegrationsHead orgSlug={ws.org.slug} current={ws.slug} workspaces={workspaces} />
        <div className="empty">Only workspace admins can manage {ws.name}&apos;s integrations.</div>
      </div>
    );
  }

  const [slack, email, webhook, livekit, semanticSearch, apiKeys, catalog, profile] = await Promise.all([
    getSlackSettings(ws.id),
    getEmailSettings(ws.id),
    getGenericWebhookSettings(ws.id),
    getLiveKitSettings(ws.id),
    getSemanticSearchSettings(ws.id),
    listApiKeys(ws.id),
    getPriceCatalog(),
    getAgentProfile(ws.id),
  ]);

  return (
    <WorkspaceProvider value={ws}>
    <IntegrationsClient
      workspaces={workspaces}
      slack={slack}
      email={email}
      webhook={webhook}
      livekit={livekit}
      livekitPlans={catalog?.plans ?? []}
      semanticSearch={semanticSearch}
      apiKeys={apiKeys}
      events={notifyEventsFor(profile)}
    />
    </WorkspaceProvider>
  );
}
