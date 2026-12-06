"use server";

import { db } from "@/lib/db";
import { getAccess, getViewer } from "@/lib/tenancy";
import { noOrganizationsYet } from "@/lib/org-admin";
import { slugProblem, workspacePath } from "@/lib/slug";

export async function createOrganization(input: { orgName: string; orgSlug: string; wsName: string; wsSlug: string }): Promise<{ ok: true; path: string } | { ok: false; error: string }> {
  const viewer = await getViewer();
  if (!viewer) return { ok: false, error: "Sign in again." };
  const access = await getAccess(viewer.id);
  if (!access.orgs.length && !(await noOrganizationsYet())) {
    return { ok: false, error: "Argus is invite-only. Ask an admin of your organization to invite you." };
  }

  const orgName = input.orgName.trim();
  const wsName = input.wsName.trim();
  if (!orgName || orgName.length > 80 || !wsName || wsName.length > 80) return { ok: false, error: "Names must be 1–80 characters." };
  const orgSlug = input.orgSlug.trim().toLowerCase();
  const wsSlug = input.wsSlug.trim().toLowerCase();
  const bad = slugProblem(orgSlug, "org") ?? slugProblem(wsSlug, "workspace");
  if (bad) return { ok: false, error: bad };

  const { error } = await db().rpc("create_organization", {
    p_user: viewer.id, p_org_slug: orgSlug, p_org_name: orgName, p_ws_slug: wsSlug, p_ws_name: wsName,
  });
  if (error) return { ok: false, error: error.code === "23505" ? "That organization URL is taken." : "Couldn't create the organization." };
  return { ok: true, path: workspacePath(orgSlug, wsSlug) };
}
