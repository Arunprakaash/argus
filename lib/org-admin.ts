import { db } from "./db";
import { isOrgRole, isWorkspaceRole, type OrgRole, type WorkspaceRole } from "./permissions";
import { peopleById, type Person } from "./people-db";

export type { Person };

// Reads for the org settings pages. Callers check org permissions first.

export type OrgMember = Person & {
  role: OrgRole;
  joinedAt: string;
  /** Workspace grants (owners and admins see every workspace regardless). */
  grants: Record<string, WorkspaceRole>;
};

export type OrgWorkspace = { id: string; slug: string; name: string; createdAt: string; sessions: number };

export type PendingInvitation = {
  id: string;
  email: string;
  role: OrgRole;
  invitedBy: string | null;
  createdAt: string;
  expiresAt: string;
  expired: boolean;
  grants: Record<string, WorkspaceRole>;
};

export async function listOrgMembers(orgId: string): Promise<OrgMember[]> {
  const sb = db();
  const [m, g] = await Promise.all([
    sb.from("org_members").select("user_id, role, created_at").eq("org_id", orgId),
    sb.from("workspace_members").select("user_id, workspace_id, role").eq("org_id", orgId),
  ]);
  if (m.error) throw new Error(`listOrgMembers: ${m.error.message}`);
  if (g.error) throw new Error(`listOrgMembers grants: ${g.error.message}`);

  const people = await peopleById((m.data ?? []).map((r) => r.user_id as string));
  const grants = new Map<string, Record<string, WorkspaceRole>>();
  for (const r of g.data ?? []) {
    if (!isWorkspaceRole(r.role)) continue;
    const u = r.user_id as string;
    grants.set(u, { ...grants.get(u), [r.workspace_id as string]: r.role });
  }
  const rank: Record<OrgRole, number> = { owner: 0, admin: 1, member: 2 };
  return (m.data ?? [])
    .flatMap((r) => {
      const id = r.user_id as string;
      if (!isOrgRole(r.role)) return [];
      const p = people.get(id) ?? { id, email: "", name: null, avatarUrl: null };
      return [{ ...p, role: r.role, joinedAt: r.created_at as string, grants: grants.get(id) ?? {} }];
    })
    .sort((a, b) => rank[a.role] - rank[b.role] || (a.name ?? a.email).localeCompare(b.name ?? b.email));
}

/**
 * Members as a viewer who can't manage members sees them: only grants on the
 * workspaces the viewer can open, so the page never names any other workspace.
 */
export function grantsVisibleTo<M extends { grants: Record<string, unknown> }>(members: M[], workspaceIds: ReadonlySet<string>): M[] {
  return members.map((m) => ({ ...m, grants: Object.fromEntries(Object.entries(m.grants).filter(([id]) => workspaceIds.has(id))) }));
}

/** Every workspace in the org by name, without the session counts. */
export async function listOrgWorkspaceNames(orgId: string): Promise<{ id: string; name: string }[]> {
  const { data, error } = await db().from("workspaces").select("id, name").eq("org_id", orgId).order("name");
  if (error) throw new Error(`listOrgWorkspaceNames: ${error.message}`);
  return (data ?? []).map((w) => ({ id: w.id as string, name: w.name as string }));
}

export async function listOrgWorkspaces(orgId: string): Promise<OrgWorkspace[]> {
  const sb = db();
  const { data, error } = await sb.from("workspaces").select("id, slug, name, created_at").eq("org_id", orgId).order("name");
  if (error) throw new Error(`listOrgWorkspaces: ${error.message}`);
  const counts = await Promise.all((data ?? []).map((w) =>
    sb.from("sessions").select("id", { count: "exact", head: true }).eq("workspace_id", w.id),
  ));
  return (data ?? []).map((w, i) => ({
    id: w.id as string,
    slug: w.slug as string,
    name: w.name as string,
    createdAt: w.created_at as string,
    sessions: counts[i].count ?? 0,
  }));
}

export async function listPendingInvitations(orgId: string): Promise<PendingInvitation[]> {
  const sb = db();
  const { data, error } = await sb
    .from("org_invitations")
    .select("id, email, role, invited_by, created_at, expires_at, invitation_workspaces(workspace_id, role)")
    .eq("org_id", orgId)
    .is("accepted_at", null)
    .is("revoked_at", null)
    .order("created_at", { ascending: false });
  if (error) throw new Error(`listPendingInvitations: ${error.message}`);
  const people = await peopleById([...new Set((data ?? []).map((r) => r.invited_by as string | null).filter((x): x is string => !!x))]);
  const now = Date.now();
  return (data ?? []).flatMap((r) => {
    if (!isOrgRole(r.role)) return [];
    const inviter = r.invited_by ? people.get(r.invited_by as string) : undefined;
    const grants: Record<string, WorkspaceRole> = {};
    for (const g of (r.invitation_workspaces ?? []) as { workspace_id: string; role: string }[]) {
      if (isWorkspaceRole(g.role)) grants[g.workspace_id] = g.role;
    }
    return [{
      id: r.id as string,
      email: r.email as string,
      role: r.role,
      invitedBy: inviter ? inviter.name || inviter.email : null,
      createdAt: r.created_at as string,
      expiresAt: r.expires_at as string,
      expired: new Date(r.expires_at as string).getTime() <= now,
      grants,
    }];
  });
}

/** True while the deployment has no organization (the first user may create one). */
export async function noOrganizationsYet(): Promise<boolean> {
  const { count, error } = await db().from("organizations").select("id", { count: "exact", head: true });
  if (error) throw new Error(`noOrganizationsYet: ${error.message}`);
  return (count ?? 0) === 0;
}
