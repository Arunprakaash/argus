import { db } from "./db";

// Profiles (name, email, avatar) for user ids. Server only.

export type Person = { id: string; email: string; name: string | null; avatarUrl: string | null };

export async function peopleById(ids: string[]): Promise<Map<string, Person>> {
  if (!ids.length) return new Map();
  const { data, error } = await db().from("profiles").select("id, email, full_name, avatar_url").in("id", ids);
  if (error) throw new Error(`peopleById: ${error.message}`);
  return new Map((data ?? []).map((p) => [p.id as string, {
    id: p.id as string,
    email: (p.email as string | null) ?? "",
    name: (p.full_name as string | null) ?? null,
    avatarUrl: (p.avatar_url as string | null) ?? null,
  }]));
}

/**
 * Everyone who can open a workspace: the org's owners and admins (they see
 * every workspace) plus the workspace's own members. The people a note can
 * @mention.
 */
export async function workspacePeople(ws: { id: string; org: { id: string } }): Promise<Map<string, Person>> {
  const [admins, members] = await Promise.all([
    db().from("org_members").select("user_id").eq("org_id", ws.org.id).in("role", ["owner", "admin"]),
    db().from("workspace_members").select("user_id").eq("workspace_id", ws.id),
  ]);
  if (admins.error) throw new Error(`workspacePeople: ${admins.error.message}`);
  if (members.error) throw new Error(`workspacePeople: ${members.error.message}`);
  return peopleById([...new Set([...(admins.data ?? []), ...(members.data ?? [])].map((r) => r.user_id as string))]);
}
