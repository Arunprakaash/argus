import { redirect } from "next/navigation";
import { defaultWorkspace } from "@/lib/shell";
import { workspaceSettingsPath, type WorkspaceSettingsSection } from "@/lib/slug";
import { requireOrg } from "@/lib/tenancy";

/** A per-workspace settings section without a workspace in the URL: open the one used last in this org, else the first. */
export default async function WorkspaceSettingsIndex({ orgSlug, section, title }: { orgSlug: string; section: WorkspaceSettingsSection; title: string }) {
  const { org, access } = await requireOrg(orgSlug);
  const ws = await defaultWorkspace({ ...access, workspaces: access.workspaces.filter((w) => w.org.id === org.id) });
  if (ws) redirect(workspaceSettingsPath(org.slug, section, ws.slug));
  return (
    <div className="content set">
      <h1 className="page">{title}</h1>
      <div className="empty">You aren&apos;t in any workspace in {org.name} yet.</div>
    </div>
  );
}
