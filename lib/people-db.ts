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
