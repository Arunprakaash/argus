import { timingSafeEqual } from "crypto";
import { env } from "./env";
import { findApiKey, readApiKeyFromRequest } from "./api-key";
import { PERMISSIONS } from "./permissions";
import { envCredentialsWorkspace, type WorkspaceId } from "./tenancy";

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/**
 * The workspace an observer batch belongs to, or null when the request isn't
 * authorized. Accepts a workspace API key with ingest:write, or the
 * deployment's INGEST_API_KEY (which delivers into the env-credentials workspace).
 * Sent as `Authorization: Bearer <key>` or `x-api-key: <key>`.
 */
export async function ingestWorkspace(req: Request): Promise<WorkspaceId | null> {
  const token = readApiKeyFromRequest(req);
  if (!token) return null;
  const key = await findApiKey(token);
  if (key) return key.scopes.includes(PERMISSIONS.ingestWrite) ? key.workspaceId : null;
  const envKey = env.ingestApiKey();
  return envKey && safeEqual(token, envKey) ? envCredentialsWorkspace() : null;
}
