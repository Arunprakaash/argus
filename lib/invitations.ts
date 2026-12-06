import { createHash, randomBytes } from "crypto";
import { db } from "./db";
import { env } from "./env";
import { renderEmailCard } from "./email-card";
import { sendResendEmail } from "./notifications";
import { initials } from "./people";
import { isOrgRole, isWorkspaceRole, ROLE_INFO, type OrgRole, type WorkspaceRole } from "./permissions";

// Invitation links carry a random token; the database keeps only its SHA-256.
// Accepting needs the token (proof the invitee received the email) and a
// signed-in account with the same email.

export const INVITE_TTL_DAYS = 7;

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export function newInviteToken(): { token: string; tokenHash: string; expiresAt: string } {
  const token = randomBytes(32).toString("base64url");
  return { token, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + INVITE_TTL_DAYS * 86_400_000).toISOString() };
}

export const inviteUrl = (token: string) => `${env.appUrl()}/invite/${token}`;

export type InvitationStatus = "pending" | "expired" | "revoked" | "accepted";

export type InvitationView = {
  id: string;
  orgId: string;
  orgName: string;
  orgSlug: string;
  email: string;
  role: OrgRole;
  invitedBy: string | null;
  status: InvitationStatus;
  /** Workspaces the invitation grants (org members only see these). */
  workspaces: { id: string; slug: string; name: string; role: WorkspaceRole }[];
};

function statusOf(r: { accepted_at: string | null; revoked_at: string | null; expires_at: string }): InvitationStatus {
  if (r.accepted_at) return "accepted";
  if (r.revoked_at) return "revoked";
  return new Date(r.expires_at) <= new Date() ? "expired" : "pending";
}

/** The invitation a link points at, or null for an unknown token. */
export async function invitationByToken(token: string): Promise<InvitationView | null> {
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) return null;
  const sb = db();
  const { data: r, error } = await sb
    .from("org_invitations")
    .select("id, org_id, email, role, invited_by, expires_at, accepted_at, revoked_at, organizations!inner(slug, name), invitation_workspaces(role, workspaces!inner(id, slug, name))")
    .eq("token_hash", hashToken(token))
    .maybeSingle();
  if (error) throw new Error(`invitationByToken: ${error.message}`);
  if (!r || !isOrgRole(r.role)) return null;

  const org = r.organizations as unknown as { slug: string; name: string };
  const grants = (r.invitation_workspaces ?? []) as unknown as { role: string; workspaces: { id: string; slug: string; name: string } }[];
  let invitedBy: string | null = null;
  if (r.invited_by) {
    const { data: p } = await sb.from("profiles").select("email, full_name").eq("id", r.invited_by).maybeSingle();
    invitedBy = p ? (p.full_name as string | null) || (p.email as string | null) : null;
  }
  return {
    id: r.id as string,
    orgId: r.org_id as string,
    orgName: org.name,
    orgSlug: org.slug,
    email: r.email as string,
    role: r.role,
    invitedBy,
    status: statusOf(r as { accepted_at: string | null; revoked_at: string | null; expires_at: string }),
    workspaces: grants.flatMap((g) => (isWorkspaceRole(g.role) ? [{ ...g.workspaces, role: g.role }] : [])),
  };
}

/** Email the link when Resend is configured. Returns whether an email went out. */
export async function sendInviteEmail(opts: { to: string; token: string; orgName: string; inviter: string; role: OrgRole }): Promise<boolean> {
  if (!process.env.RESEND_API_KEY) return false;
  const url = inviteUrl(opts.token);
  const role = ROLE_INFO[opts.role].title.toLowerCase();
  const expiry = `The link works for ${INVITE_TTL_DAYS} days and only for ${opts.to}.`;
  const text = [
    `${opts.inviter} invited you to join ${opts.orgName} on Argus as ${role}.`,
    "",
    `Accept the invitation: ${url}`,
    "",
    expiry,
  ].join("\n");
  const html = renderEmailCard({
    preheader: `${opts.inviter} invited you to join ${opts.orgName} on Argus.`,
    actor: { name: opts.inviter, initials: initials({ name: opts.inviter }) },
    title: `${opts.inviter} invited you to join ${opts.orgName}`,
    strong: [opts.inviter, opts.orgName],
    context: `On Argus, as ${role}`,
    body: expiry,
    cta: { label: "Accept invitation", url },
    footer: "If you weren't expecting this, you can ignore it.",
  });
  await sendResendEmail(opts.to, `Join ${opts.orgName} on Argus`, text, html);
  return true;
}
