import {
  getEmailSettings,
  getGenericWebhookSettings,
  getLiveKitSettings,
  getSemanticSearchSettings,
  getSlackSettings,
} from "@/lib/settings";
import { listApiKeys } from "@/lib/api-key";
import { getPriceCatalog } from "@/lib/pricing";
import { PERMISSIONS } from "@/lib/permissions";
import { can, requireWorkspace } from "@/lib/tenancy";
import IntegrationsClient from "./IntegrationsClient";

export default async function IntegrationsPage({ params }: { params: Promise<{ org: string; workspace: string }> }) {
  const { org, workspace } = await params;
  const { ws } = await requireWorkspace(org, workspace);

  // Webhook URLs and keys are secrets: only workspace admins see this page's contents.
  if (!can(ws, PERMISSIONS.workspaceManage)) {
    return (
      <div className="content">
        <h1 className="page">Integrations</h1>
        <p className="sub">Where alerts go, and what Argus connects to.</p>
        <div className="empty">Integrations are managed by the admins of {ws.name}.</div>
      </div>
    );
  }

  const [slack, email, webhook, livekit, semanticSearch, apiKeys, catalog] = await Promise.all([
    getSlackSettings(ws.id),
    getEmailSettings(ws.id),
    getGenericWebhookSettings(ws.id),
    getLiveKitSettings(ws.id),
    getSemanticSearchSettings(ws.id),
    listApiKeys(ws.id),
    getPriceCatalog(),
  ]);

  return (
    <IntegrationsClient
      slack={slack}
      email={email}
      webhook={webhook}
      livekit={livekit}
      livekitPlans={catalog?.plans ?? []}
      semanticSearch={semanticSearch}
      apiKeys={apiKeys}
    />
  );
}
