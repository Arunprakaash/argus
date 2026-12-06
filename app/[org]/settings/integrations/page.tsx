import { redirect } from "next/navigation";
import { defaultWorkspace } from "@/lib/shell";
import { integrationsSettingsPath } from "@/lib/slug";
import { requireOrg } from "@/lib/tenancy";

// Integrations belong to a workspace: open the one used last in this org, else the first.
export default async function IntegrationsIndex({ params }: { params: Promise<{ org: string }> }) {
  const { org, access } = await requireOrg((await params).org);
  const ws = await defaultWorkspace({ ...access, workspaces: access.workspaces.filter((w) => w.org.id === org.id) });
  if (ws) redirect(integrationsSettingsPath(org.slug, ws.slug));
  return (
    <div className="content set">
      <h1 className="page">Integrations</h1>
      <div className="empty">You aren&apos;t in any workspace in {org.name} yet.</div>
    </div>
  );
}
