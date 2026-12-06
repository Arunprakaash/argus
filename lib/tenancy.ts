import { cache } from "react";
import { notFound, redirect } from "next/navigation";
import { NextResponse } from "next/server";
import { db } from "./db";
import { supabaseServer } from "./supabase-server";
import { workspacePath } from "./slug";
import {
  effectiveWorkspaceRole,
  isOrgRole,
  isWorkspaceRole,
  ORG_ROLE_PERMISSIONS,
  permissionsForWorkspaceRole,
  type OrgPermission,
  type OrgRole,
  type Permission,
  type WorkspaceRole,
} from "./permissions";

// Who the signed-in person is and which orgs and workspaces they can reach.
// Every data function takes a WorkspaceId, and a WorkspaceId only comes out of
// an access check here (or a workspace-bound credential in ingest / MCP), so
// a query can't silently run without a tenant.

/** A workspace id that has passed an access check. */
export type WorkspaceId = string & { readonly __brand: "WorkspaceId" };

/**
 * For credentials that are themselves bound to one workspace (an API key row,
 * the deployment's env credentials). Never call it with user input.
 */
export const workspaceIdFromCredential = (id: string) => id as WorkspaceId;

export type Viewer = { id: string; email: string; name: string | null; avatarUrl: string | null };

export type OrgAccess = {
  id: string;
  slug: string;
  name: string;
  logoUrl: string | null;
  role: OrgRole;
  permissions: OrgPermission[];
};

export type WorkspaceAccess = {
  id: WorkspaceId;
  slug: string;
  name: string;
  org: OrgAccess;
  role: WorkspaceRole;
  permissions: Permission[];
  /** URL prefix: /{org}/{workspace} */
  path: string;
};

export type Access = { orgs: OrgAccess[]; workspaces: WorkspaceAccess[] };

const str = (v: unknown) => (typeof v === "string" && v ? v : null);

/** The signed-in user (JWT verified locally against the project's keys), or null. */
export const getViewer = cache(async (): Promise<Viewer | null> => {
  const supabase = await supabaseServer();
  const { data } = await supabase.auth.getClaims();
  const c = data?.claims;
  if (!c?.sub) return null;
  const meta = (c.user_metadata ?? {}) as Record<string, unknown>;
  return {
    id: c.sub,
    email: str(c.email) ?? "",
    name: str(meta.full_name) ?? str(meta.name),
    avatarUrl: str(meta.avatar_url) ?? str(meta.picture),
  };
});

/** Orgs and workspaces a user can reach, with their effective roles. */
export const getAccess = cache(async (userId: string): Promise<Access> => {
  // One round trip: memberships with their orgs' workspaces, and this user's
  // workspace grants, in parallel.
  const sb = db();
  const [memberRes, grantRes] = await Promise.all([
    sb.from("org_members").select("role, organizations!inner(id, slug, name, logo_url, workspaces(id, slug, name))").eq("user_id", userId),
    sb.from("workspace_members").select("workspace_id, role").eq("user_id", userId),
  ]);
  if (memberRes.error) throw new Error(`getAccess: ${memberRes.error.message}`);
  if (grantRes.error) throw new Error(`getAccess grants: ${grantRes.error.message}`);

  type OrgRow = { id: string; slug: string; name: string; logo_url: string | null; workspaces: { id: string; slug: string; name: string }[] };
  const memberships = (memberRes.data ?? []).flatMap((m) =>
    isOrgRole(m.role) ? [{ role: m.role, org: m.organizations as unknown as OrgRow }] : []);

  const orgs: OrgAccess[] = memberships.map(({ role, org: o }) => ({ id: o.id, slug: o.slug, name: o.name, logoUrl: o.logo_url, role, permissions: ORG_ROLE_PERMISSIONS[role] }));
  orgs.sort((a, b) => a.name.localeCompare(b.name));

  const granted = new Map((grantRes.data ?? []).map((g) => [g.workspace_id as string, g.role as string]));
  const orgById = new Map(orgs.map((o) => [o.id, o]));
  const workspaces: WorkspaceAccess[] = memberships.flatMap(({ org: o }) => o.workspaces.flatMap((w) => {
    const org = orgById.get(o.id)!;
    const grant = granted.get(w.id);
    const role = effectiveWorkspaceRole(org.role, isWorkspaceRole(grant) ? grant : null);
    if (!role) return [];
    return [{
      id: w.id as WorkspaceId,
      slug: w.slug,
      name: w.name,
      org,
      role,
      permissions: permissionsForWorkspaceRole(role),
      path: workspacePath(org.slug, w.slug),
    }];
  }));
  workspaces.sort((a, b) => a.org.name.localeCompare(b.org.name) || a.name.localeCompare(b.name));
  return { orgs, workspaces };
});

// ── Pages ───────────────────────────────────────────────────────────────────

export async function requireViewer(): Promise<Viewer> {
  const viewer = await getViewer();
  if (!viewer) redirect("/login");
  return viewer;
}

/** The workspace at /{org}/{workspace}, or a 404 when it doesn't exist or isn't the viewer's. */
export async function requireWorkspace(orgSlug: string, wsSlug: string): Promise<{ viewer: Viewer; ws: WorkspaceAccess; access: Access }> {
  const viewer = await requireViewer();
  const access = await getAccess(viewer.id);
  const ws = access.workspaces.find((w) => w.org.slug === orgSlug && w.slug === wsSlug);
  if (!ws) notFound();
  return { viewer, ws, access };
}

/** The org at /{org}, or a 404. */
export async function requireOrg(orgSlug: string): Promise<{ viewer: Viewer; org: OrgAccess; access: Access }> {
  const viewer = await requireViewer();
  const access = await getAccess(viewer.id);
  const org = access.orgs.find((o) => o.slug === orgSlug);
  if (!org) notFound();
  return { viewer, org, access };
}

export const can = (ws: Pick<WorkspaceAccess, "permissions">, p: Permission) => ws.permissions.includes(p);
export const canOrg = (org: Pick<OrgAccess, "permissions">, p: OrgPermission) => org.permissions.includes(p);

// ── API routes ──────────────────────────────────────────────────────────────

type Denied = NextResponse<{ error: string }>;
const deny = (status: 401 | 403 | 404, error: string): Denied => NextResponse.json({ error }, { status });
export const isDenied = (v: unknown): v is Denied => v instanceof NextResponse;

/** The caller's access to a workspace by id, requiring `perm`. 404 hides workspaces they can't see. */
export async function workspaceForApi(
  workspaceId: string,
  perm: Permission,
): Promise<{ viewer: Viewer; ws: WorkspaceAccess } | Denied> {
  const viewer = await getViewer();
  if (!viewer) return deny(401, "unauthorized");
  const ws = (await getAccess(viewer.id)).workspaces.find((w) => w.id === workspaceId);
  if (!ws) return deny(404, "not found");
  if (!can(ws, perm)) return deny(403, "You don't have permission to do that in this workspace.");
  return { viewer, ws };
}

/** Same, for a session id: the session's workspace decides. */
export async function sessionForApi(
  sessionId: string,
  perm: Permission,
): Promise<{ viewer: Viewer; ws: WorkspaceAccess } | Denied> {
  const viewer = await getViewer();
  if (!viewer) return deny(401, "unauthorized");
  const workspaceId = await workspaceOfSession(sessionId);
  if (!workspaceId) return deny(404, "not found");
  return workspaceForApi(workspaceId, perm);
}

/** The caller's access to an org by id, requiring `perm`, for server actions. */
export async function orgForAction(
  orgId: string,
  perm: OrgPermission | null,
): Promise<{ viewer: Viewer; org: OrgAccess; access: Access } | { error: string }> {
  const viewer = await getViewer();
  if (!viewer) return { error: "Sign in again." };
  const access = await getAccess(viewer.id);
  const org = access.orgs.find((o) => o.id === orgId);
  if (!org) return { error: "Organization not found." };
  if (perm && !canOrg(org, perm)) return { error: "You don't have permission to do that in this organization." };
  return { viewer, org, access };
}

/** Raw lookup (no access check): which workspace a session belongs to. */
export async function workspaceOfSession(sessionId: string): Promise<string | null> {
  if (!/^[0-9a-f-]{36}$/i.test(sessionId)) return null;
  const { data, error } = await db().from("sessions").select("workspace_id").eq("id", sessionId).maybeSingle();
  if (error) throw new Error(`workspaceOfSession: ${error.message}`);
  return (data?.workspace_id as string | undefined) ?? null;
}

/** Workspace that data sent with the deployment's own credentials (INGEST_API_KEY, LiveKit env keys) belongs to. */
export async function envCredentialsWorkspace(): Promise<WorkspaceId | null> {
  const { data, error } = await db().from("settings").select("value").eq("key", "env_credentials_workspace").maybeSingle();
  if (error) throw new Error(`envCredentialsWorkspace: ${error.message}`);
  const id = (data?.value as { workspace_id?: string } | undefined)?.workspace_id;
  return id ? workspaceIdFromCredential(id) : null;
}
