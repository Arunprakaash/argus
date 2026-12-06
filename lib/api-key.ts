import { createHash, randomBytes } from "crypto";
import { db } from "./db";
import type { ApiKeyRow } from "./integration-types";
import { isPermission, type Permission } from "./permissions";
import { workspaceIdFromCredential, type WorkspaceId } from "./tenancy";

// Workspace API keys. A key belongs to exactly one workspace and carries its
// own scopes (see API_KEY_PRESETS); only the SHA-256 of the key is stored.

export const API_KEY_PREFIX = "argus_";

export function generateApiKey(): { key: string; prefix: string; hash: string } {
  const key = `${API_KEY_PREFIX}${randomBytes(24).toString("hex")}`;
  const prefix = key.slice(0, 12);
  const hash = hashApiKey(key);
  return { key, prefix, hash };
}

export function hashApiKey(key: string): string {
  return createHash("sha256").update(key).digest("hex");
}

export function readApiKeyFromRequest(req: Request): string | null {
  const auth = req.headers.get("authorization");
  if (auth?.startsWith("Bearer ")) return auth.slice(7).trim() || null;
  const header = req.headers.get("x-api-key");
  return header?.trim() || null;
}

export type ApiKeyRecord = { id: string; name: string; workspaceId: WorkspaceId; scopes: Permission[] };

/** The key's record (workspace + scopes), or null when it isn't a live Argus key. */
export async function findApiKey(key: string | null): Promise<ApiKeyRecord | null> {
  if (!key?.startsWith(API_KEY_PREFIX)) return null;
  const { data, error } = await db()
    .from("api_keys")
    .select("id, name, workspace_id, scopes")
    .eq("key_hash", hashApiKey(key))
    .maybeSingle();
  if (error) throw new Error(`findApiKey: ${error.message}`);
  if (!data) return null;
  void db().from("api_keys").update({ last_used_at: new Date().toISOString() }).eq("id", data.id);
  return {
    id: data.id,
    name: data.name,
    workspaceId: workspaceIdFromCredential(data.workspace_id),
    scopes: ((data.scopes ?? []) as string[]).filter(isPermission),
  };
}

export async function listApiKeys(ws: WorkspaceId): Promise<ApiKeyRow[]> {
  const { data, error } = await db()
    .from("api_keys")
    .select("id, name, key_prefix, created_at, last_used_at, scopes")
    .eq("workspace_id", ws)
    .order("created_at", { ascending: false });
  if (error) throw new Error(`listApiKeys: ${error.message}`);
  return (data ?? []) as ApiKeyRow[];
}
