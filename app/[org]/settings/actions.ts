"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { orgForAction, envCredentialsWorkspace } from "@/lib/tenancy";
import { displayName } from "@/lib/people";
import { slugProblem } from "@/lib/slug";
import { ORG_PERMISSIONS, isOrgRole, isWorkspaceRole, type OrgRole, type WorkspaceRole } from "@/lib/permissions";
import { inviteUrl, newInviteToken, sendInviteEmail } from "@/lib/invitations";
import { MAX_INVITE_EMAILS, isEmail, normalizeEmail } from "@/lib/email";
import { ORG_LOGO, isLogoType, isLogoUrl } from "@/lib/org-logo";

// Org settings mutations. Every action re-checks the caller's org permission;
// the database enforces the rest (one owner minimum, grants inside the org).

export type ActionResult<T = object> = ({ ok: true } & T) | { ok: false; error: string };

const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });
const refresh = () => revalidatePath("/[org]", "layout");

/** Postgres messages worth showing as-is (our own raise exception / check names). */
function dbError(e: { code?: string; message: string }, taken = "That URL is already taken."): string {
  if (e.code === "23505") return taken;
  if (e.code === "23514" || e.code === "P0001") return e.message;
  return "Something went wrong. Try again.";
}

const MAX_NAME = 80;
function cleanName(name: unknown): string | null {
  const n = typeof name === "string" ? name.trim() : "";
  return n && n.length <= MAX_NAME ? n : null;
}

/** Changing who is (or becomes) an owner needs the owners permission. */
const touchesOwner = (...roles: (OrgRole | null | undefined)[]) => roles.includes("owner");

// ── Organization ────────────────────────────────────────────────────────────

export async function updateOrg(orgId: string, input: { name: string; slug: string }): Promise<ActionResult<{ slug: string }>> {
  const r = await orgForAction(orgId, ORG_PERMISSIONS.manage);
  if ("error" in r) return fail(r.error);
  const name = cleanName(input.name);
  if (!name) return fail(`Name must be 1–${MAX_NAME} characters.`);
  const slug = input.slug.trim().toLowerCase();
  const bad = slugProblem(slug, "org");
  if (bad) return fail(bad);

  const { error } = await db().from("organizations").update({ name, slug }).eq("id", orgId);
  if (error) return fail(dbError(error));
  refresh();
  return { ok: true, slug };
}

/** Storage path of a logo we host, or null for a pasted URL. */
function hostedLogoPath(url: string | null): string | null {
  if (!url) return null;
  const prefix = db().storage.from(ORG_LOGO.bucket).getPublicUrl("").data.publicUrl;
  return url.startsWith(prefix) ? url.slice(prefix.length).replace(/^\//, "") : null;
}

/** Point the org at a new logo (or none) and delete the old hosted file. */
async function replaceLogo(orgId: string, url: string | null): Promise<ActionResult<{ url: string | null }>> {
  const { data: before } = await db().from("organizations").select("logo_url").eq("id", orgId).maybeSingle();
  const { error } = await db().from("organizations").update({ logo_url: url }).eq("id", orgId);
  if (error) return fail(dbError(error));
  const old = hostedLogoPath((before?.logo_url as string | null) ?? null);
  if (old && old !== hostedLogoPath(url)) await db().storage.from(ORG_LOGO.bucket).remove([old]);
  refresh();
  return { ok: true, url };
}

export async function uploadOrgLogo(orgId: string, form: FormData): Promise<ActionResult<{ url: string | null }>> {
  const r = await orgForAction(orgId, ORG_PERMISSIONS.manage);
  if ("error" in r) return fail(r.error);
  const file = form.get("file");
  if (!(file instanceof File) || !file.size) return fail("Choose an image.");
  if (!isLogoType(file.type)) return fail("Use a PNG, JPEG, WebP, GIF or SVG.");
  if (file.size > ORG_LOGO.maxBytes) return fail(`Keep it under ${ORG_LOGO.maxBytes / 1024} KB.`);

  const ext = file.type === "image/svg+xml" ? "svg" : file.type === "image/jpeg" ? "jpg" : file.type.split("/")[1];
  const path = `${orgId}/${randomUUID()}.${ext}`;
  const bucket = db().storage.from(ORG_LOGO.bucket);
  const { error } = await bucket.upload(path, file, { contentType: file.type, cacheControl: "31536000" });
  if (error) return fail("Upload failed. Try again.");
  return replaceLogo(orgId, bucket.getPublicUrl(path).data.publicUrl);
}

/** Use a pasted image URL, or null to remove the logo. */
export async function setOrgLogoUrl(orgId: string, url: string | null): Promise<ActionResult<{ url: string | null }>> {
  const r = await orgForAction(orgId, ORG_PERMISSIONS.manage);
  if ("error" in r) return fail(r.error);
  const clean = url?.trim() || null;
  if (clean && !isLogoUrl(clean)) return fail("Use an https:// image link.");
  return replaceLogo(orgId, clean);
}

export async function deleteOrg(orgId: string, confirmSlug: string): Promise<ActionResult> {
  const r = await orgForAction(orgId, ORG_PERMISSIONS.owners);
  if ("error" in r) return fail(r.error);
  if (confirmSlug.trim() !== r.org.slug) return fail(`Type ${r.org.slug} to confirm.`);
  const envWs = await envCredentialsWorkspace();
  if (envWs) {
    const { data } = await db().from("workspaces").select("id").eq("org_id", orgId).eq("id", envWs).maybeSingle();
    if (data) return fail("This organization receives the deployment's own interview data (INGEST_API_KEY / LiveKit webhook). Point that at another workspace first.");
  }
  const { error } = await db().from("organizations").delete().eq("id", orgId);
  if (error) return fail(dbError(error));
  refresh();
  return { ok: true };
}

// ── Members ─────────────────────────────────────────────────────────────────

export async function setOrgRole(orgId: string, userId: string, role: string): Promise<ActionResult> {
  if (!isOrgRole(role)) return fail("Unknown role.");
  const r = await orgForAction(orgId, ORG_PERMISSIONS.members);
  if ("error" in r) return fail(r.error);
  const { data: cur } = await db().from("org_members").select("role").eq("org_id", orgId).eq("user_id", userId).maybeSingle();
  if (!cur) return fail("That person isn't a member any more.");
  if (touchesOwner(role, cur.role as OrgRole) && !r.org.permissions.includes(ORG_PERMISSIONS.owners)) {
    return fail("Only owners can add or remove owners.");
  }
  const { error } = await db().from("org_members").update({ role }).eq("org_id", orgId).eq("user_id", userId);
  if (error) return fail(dbError(error));
  refresh();
  return { ok: true };
}

export async function setWorkspaceRole(orgId: string, userId: string, workspaceId: string, role: string | null): Promise<ActionResult> {
  if (role !== null && !isWorkspaceRole(role)) return fail("Unknown role.");
  const r = await orgForAction(orgId, ORG_PERMISSIONS.members);
  if ("error" in r) return fail(r.error);
  const sb = db();
  const { error } = role
    ? await sb.from("workspace_members").upsert({ workspace_id: workspaceId, org_id: orgId, user_id: userId, role }, { onConflict: "workspace_id,user_id" })
    : await sb.from("workspace_members").delete().eq("org_id", orgId).eq("workspace_id", workspaceId).eq("user_id", userId);
  if (error) return fail(dbError(error));
  refresh();
  return { ok: true };
}

/** Remove someone from the org (or leave it yourself). */
export async function removeMember(orgId: string, userId: string): Promise<ActionResult<{ left: boolean }>> {
  const self = await orgForAction(orgId, null);
  if ("error" in self) return fail(self.error);
  const leaving = self.viewer.id === userId;
  if (!leaving) {
    if (!self.org.permissions.includes(ORG_PERMISSIONS.members)) return fail("You don't have permission to remove people.");
    const { data: cur } = await db().from("org_members").select("role").eq("org_id", orgId).eq("user_id", userId).maybeSingle();
    if (!cur) return { ok: true, left: false };
    if (cur.role === "owner" && !self.org.permissions.includes(ORG_PERMISSIONS.owners)) return fail("Only owners can remove an owner.");
  }
  const { error } = await db().from("org_members").delete().eq("org_id", orgId).eq("user_id", userId);
  if (error) return fail(dbError(error));
  refresh();
  return { ok: true, left: leaving };
}

// ── Invitations ─────────────────────────────────────────────────────────────

export type InviteOutcome = { email: string; status: "sent" | "link" | "member" | "invalid"; link?: string };

export async function inviteMembers(
  orgId: string,
  input: { emails: string[]; role: string; grants: { workspaceId: string; role: string }[] },
): Promise<ActionResult<{ results: InviteOutcome[] }>> {
  const r = await orgForAction(orgId, ORG_PERMISSIONS.members);
  if ("error" in r) return fail(r.error);
  const role = input.role;
  if (!isOrgRole(role)) return fail("Unknown role.");
  if (touchesOwner(role) && !r.org.permissions.includes(ORG_PERMISSIONS.owners)) return fail("Only owners can invite owners.");

  const grants = input.grants.filter((g): g is { workspaceId: string; role: WorkspaceRole } => isWorkspaceRole(g.role));
  const emails = [...new Set(input.emails.map(normalizeEmail).filter(Boolean))];
  if (!emails.length) return fail("Add at least one email address.");
  if (emails.length > MAX_INVITE_EMAILS) return fail(`Invite at most ${MAX_INVITE_EMAILS} people at a time.`);

  const sb = db();
  // Workspace grants must point into this org (the FK would reject others anyway).
  if (grants.length) {
    const { data } = await sb.from("workspaces").select("id").eq("org_id", orgId).in("id", grants.map((g) => g.workspaceId));
    if ((data ?? []).length !== new Set(grants.map((g) => g.workspaceId)).size) return fail("Unknown workspace.");
  }

  // Already members (by profile email)?
  const { data: profiles } = await sb.from("profiles").select("id, email").in("email", emails);
  const idByEmail = new Map((profiles ?? []).map((p) => [String(p.email).toLowerCase(), p.id as string]));
  const known = [...idByEmail.values()];
  const { data: members } = known.length
    ? await sb.from("org_members").select("user_id").eq("org_id", orgId).in("user_id", known)
    : { data: [] };
  const memberIds = new Set((members ?? []).map((m) => m.user_id as string));

  const inviter = displayName(r.viewer);
  const results: InviteOutcome[] = [];
  for (const email of emails) {
    if (!isEmail(email)) { results.push({ email, status: "invalid" }); continue; }
    const uid = idByEmail.get(email);
    if (uid && memberIds.has(uid)) { results.push({ email, status: "member" }); continue; }

    // Re-inviting replaces any open invitation for the same email.
    await sb.from("org_invitations").update({ revoked_at: new Date().toISOString() })
      .eq("org_id", orgId).eq("email", email).is("accepted_at", null).is("revoked_at", null);
    const { token, tokenHash, expiresAt } = newInviteToken();
    const { data: inv, error } = await sb.from("org_invitations")
      .insert({ org_id: orgId, email, role, token_hash: tokenHash, invited_by: r.viewer.id, expires_at: expiresAt })
      .select("id").single();
    if (error) return fail(dbError(error, `${email} already has an open invitation.`));
    if (grants.length && role === "member") {
      const { error: gErr } = await sb.from("invitation_workspaces")
        .insert(grants.map((g) => ({ invitation_id: inv.id, org_id: orgId, workspace_id: g.workspaceId, role: g.role })));
      if (gErr) return fail(dbError(gErr));
    }
    const sent = await sendInviteEmail({ to: email, token, orgName: r.org.name, inviter, role }).catch(() => false);
    results.push({ email, status: sent ? "sent" : "link", link: inviteUrl(token) });
  }
  refresh();
  return { ok: true, results };
}

/** New link (and email) for an open invitation; the old link stops working. */
export async function resendInvitation(orgId: string, invitationId: string): Promise<ActionResult<{ sent: boolean; link: string }>> {
  const r = await orgForAction(orgId, ORG_PERMISSIONS.members);
  if ("error" in r) return fail(r.error);
  const { token, tokenHash, expiresAt } = newInviteToken();
  const { data: inv, error } = await db().from("org_invitations")
    .update({ token_hash: tokenHash, expires_at: expiresAt })
    .eq("org_id", orgId).eq("id", invitationId).is("accepted_at", null).is("revoked_at", null)
    .select("email, role").maybeSingle();
  if (error) return fail(dbError(error));
  if (!inv || !isOrgRole(inv.role)) return fail("That invitation was already accepted or revoked.");
  const sent = await sendInviteEmail({ to: inv.email as string, token, orgName: r.org.name, inviter: displayName(r.viewer), role: inv.role }).catch(() => false);
  refresh();
  return { ok: true, sent, link: inviteUrl(token) };
}

export async function revokeInvitation(orgId: string, invitationId: string): Promise<ActionResult> {
  const r = await orgForAction(orgId, ORG_PERMISSIONS.members);
  if ("error" in r) return fail(r.error);
  const { error } = await db().from("org_invitations").update({ revoked_at: new Date().toISOString() })
    .eq("org_id", orgId).eq("id", invitationId).is("accepted_at", null);
  if (error) return fail(dbError(error));
  refresh();
  return { ok: true };
}

// ── Workspaces ──────────────────────────────────────────────────────────────

function workspaceInput(input: { name: string; slug: string }): { name: string; slug: string } | string {
  const name = cleanName(input.name);
  if (!name) return `Name must be 1–${MAX_NAME} characters.`;
  const slug = input.slug.trim().toLowerCase();
  return slugProblem(slug, "workspace") ?? { name, slug };
}

export async function createWorkspace(orgId: string, input: { name: string; slug: string }): Promise<ActionResult<{ path: string }>> {
  const r = await orgForAction(orgId, ORG_PERMISSIONS.workspaces);
  if ("error" in r) return fail(r.error);
  const v = workspaceInput(input);
  if (typeof v === "string") return fail(v);
  const { error } = await db().from("workspaces").insert({ org_id: orgId, ...v, created_by: r.viewer.id });
  if (error) return fail(dbError(error, "This organization already has a workspace with that URL."));
  refresh();
  return { ok: true, path: `/${r.org.slug}/${v.slug}` };
}

export async function updateWorkspace(orgId: string, workspaceId: string, input: { name: string; slug: string }): Promise<ActionResult> {
  const r = await orgForAction(orgId, ORG_PERMISSIONS.workspaces);
  if ("error" in r) return fail(r.error);
  const v = workspaceInput(input);
  if (typeof v === "string") return fail(v);
  const { error } = await db().from("workspaces").update(v).eq("org_id", orgId).eq("id", workspaceId);
  if (error) return fail(dbError(error, "This organization already has a workspace with that URL."));
  refresh();
  return { ok: true };
}

/** Deletes the workspace and all of its sessions, settings and keys. */
export async function deleteWorkspace(orgId: string, workspaceId: string, confirmSlug: string): Promise<ActionResult> {
  const r = await orgForAction(orgId, ORG_PERMISSIONS.workspaces);
  if ("error" in r) return fail(r.error);
  const sb = db();
  const { data: ws } = await sb.from("workspaces").select("slug").eq("org_id", orgId).eq("id", workspaceId).maybeSingle();
  if (!ws) return fail("Workspace not found.");
  if (confirmSlug.trim() !== ws.slug) return fail(`Type ${ws.slug} to confirm.`);
  if ((await envCredentialsWorkspace()) === workspaceId) {
    return fail("This workspace receives the deployment's own interview data (INGEST_API_KEY / LiveKit webhook), so it can't be deleted.");
  }
  const { error } = await sb.from("workspaces").delete().eq("org_id", orgId).eq("id", workspaceId);
  if (error) return fail(dbError(error));
  refresh();
  return { ok: true };
}
