import { db } from "./db";
import { PERMISSIONS } from "./permissions";
import type { SavedViewLink } from "./saved-views-shape";
import { can, type WorkspaceAccess } from "./tenancy";

export * from "./saved-views-shape";

/** The viewer's own views and the workspace's shared ones, oldest first. */
export async function listSavedViews(ws: WorkspaceAccess, viewerId: string): Promise<SavedViewLink[]> {
  const { data, error } = await db()
    .from("saved_views")
    .select("id, name, query, shared, owner_id")
    .eq("workspace_id", ws.id)
    .or(`owner_id.eq.${viewerId},shared.eq.true`)
    .order("created_at");
  if (error) throw new Error(`saved views: ${error.message}`);
  const admin = can(ws, PERMISSIONS.workspaceManage);
  return (data ?? []).map((v) => {
    const mine = v.owner_id === viewerId;
    return { id: v.id, name: v.name, query: v.query, shared: v.shared, mine, canDelete: mine || (v.shared && admin) };
  });
}
