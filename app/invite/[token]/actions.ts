"use server";

import { MIN_PASSWORD } from "@/lib/auth-paths";
import { db } from "@/lib/db";
import { getAccess, getViewer } from "@/lib/tenancy";
import { invitationByToken, type InvitationView } from "@/lib/invitations";
import { supabaseServer } from "@/lib/supabase-server";
import { orgPath } from "@/lib/slug";

type Result = { ok: true; path: string } | { ok: false; error: string };


async function pending(token: string): Promise<InvitationView | string> {
  const inv = await invitationByToken(token);
  if (!inv) return "This invitation link isn't valid.";
  if (inv.status !== "pending") return "This invitation is no longer valid.";
  return inv;
}

/** Join the org as the signed-in user (whose email must match the invitation). */
async function accept(inv: InvitationView, user: { id: string; email: string }): Promise<Result> {
  const { error } = await db().rpc("accept_invitation", { p_invitation: inv.id, p_user: user.id, p_email: user.email });
  if (error) return { ok: false, error: error.code === "P0001" ? error.message : "Couldn't accept the invitation. Try again." };
  // Land in the first workspace they can open in the org they just joined.
  const ws = (await getAccess(user.id)).workspaces.find((w) => w.org.id === inv.orgId);
  return { ok: true, path: ws?.path ?? orgPath(inv.orgSlug) };
}

export async function acceptInvite(token: string): Promise<Result> {
  const inv = await pending(token);
  if (typeof inv === "string") return { ok: false, error: inv };
  const viewer = await getViewer();
  if (!viewer) return { ok: false, error: "Sign in first." };
  if (viewer.email.toLowerCase() !== inv.email) return { ok: false, error: `This invitation is for ${inv.email}.` };
  return accept(inv, viewer);
}

/**
 * Create a password account for the invited email and join. The link token is
 * the proof the person owns the address, so the email is created confirmed.
 */
export async function signUpWithInvite(token: string, input: { name: string; password: string }): Promise<Result> {
  const inv = await pending(token);
  if (typeof inv === "string") return { ok: false, error: inv };
  if (input.password.length < MIN_PASSWORD) return { ok: false, error: `Use at least ${MIN_PASSWORD} characters.` };
  const name = input.name.trim().slice(0, 80);

  const { data, error } = await db().auth.admin.createUser({
    email: inv.email,
    password: input.password,
    email_confirm: true,
    user_metadata: name ? { full_name: name } : {},
  });
  if (error || !data.user) {
    const exists = error?.status === 422 || /already|registered|exists/i.test(error?.message ?? "");
    return { ok: false, error: exists ? "An account with this email already exists. Sign in instead." : "Couldn't create your account. Try again." };
  }

  const supabase = await supabaseServer();
  const { error: signInError } = await supabase.auth.signInWithPassword({ email: inv.email, password: input.password });
  if (signInError) return { ok: false, error: "Account created, but signing in failed. Sign in from the login page." };
  return accept(inv, { id: data.user.id, email: inv.email });
}
