import { requireOrg, canOrg } from "@/lib/tenancy";
import { ORG_PERMISSIONS } from "@/lib/permissions";
import { listOrgWorkspaces } from "@/lib/org-admin";
import { workspacePath } from "@/lib/slug";
import WorkspacesClient from "./WorkspacesClient";

export default async function WorkspacesPage({ params }: { params: Promise<{ org: string }> }) {
  const { org, access } = await requireOrg((await params).org);
  const all = await listOrgWorkspaces(org.id);
  const canManage = canOrg(org, ORG_PERMISSIONS.workspaces);
  // Members only see the workspaces they're in.
  const visible = new Set(access.workspaces.filter((w) => w.org.id === org.id).map((w) => w.id as string));
  const workspaces = (canManage ? all : all.filter((w) => visible.has(w.id))).map((w) => ({
    ...w,
    path: visible.has(w.id) ? workspacePath(org.slug, w.slug) : null,
  }));

  return (
    <div className="content">
      <h1 className="page">Workspaces</h1>
      <p className="sub">One workspace per agent or environment. Sessions, integrations and API keys belong to a workspace.</p>
      <WorkspacesClient orgId={org.id} orgSlug={org.slug} canManage={canManage} workspaces={workspaces} />
    </div>
  );
}
