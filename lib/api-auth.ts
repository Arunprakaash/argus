import { NextResponse } from "next/server";
import { findApiKey, readApiKeyFromRequest } from "./api-key";
import type { Permission } from "./permissions";
import { getViewer, isDenied, workspaceForApi, workspaceOfSession, type WorkspaceId } from "./tenancy";

// REST callers are either a signed-in dashboard user or a workspace API key.
// Both resolve to one workspace the caller may act in, with `perm`.

export type Caller = { workspaceId: WorkspaceId; label: string; kind: "user" | "key"; userId: string | null };
type Denied = NextResponse<{ error: string }>;

const deny = (status: 401 | 403 | 404, error: string): Denied => NextResponse.json({ error }, { status });

/**
 * The workspace a request acts in. An API key decides it (and `workspaceId`, if
 * given, must match); a dashboard user must name it and be allowed in it.
 */
export async function callerForWorkspace(req: Request, perm: Permission, workspaceId?: string | null): Promise<Caller | Denied> {
  const token = readApiKeyFromRequest(req);
  if (token) {
    const key = await findApiKey(token);
    if (!key) return deny(401, "unauthorized");
    if (workspaceId && workspaceId !== key.workspaceId) return deny(404, "not found");
    if (!key.scopes.includes(perm)) return deny(403, `This key lacks ${perm}.`);
    return { workspaceId: key.workspaceId, label: `${key.name} (API key)`, kind: "key", userId: null };
  }
  if (!(await getViewer())) return deny(401, "unauthorized");
  if (!workspaceId) return NextResponse.json({ error: "workspace required" }, { status: 400 });
  const r = await workspaceForApi(workspaceId, perm);
  if (isDenied(r)) return r;
  return { workspaceId: r.ws.id, label: r.viewer.email, kind: "user", userId: r.viewer.id };
}

/** Same, where a session id names the workspace. */
export async function callerForSession(req: Request, sessionId: string, perm: Permission): Promise<Caller | Denied> {
  // Authenticate before looking the session up, so anonymous callers can't probe ids.
  if (!readApiKeyFromRequest(req) && !(await getViewer())) return deny(401, "unauthorized");
  const workspaceId = await workspaceOfSession(sessionId);
  if (!workspaceId) return deny(404, "not found");
  return callerForWorkspace(req, perm, workspaceId);
}

export { isDenied };
