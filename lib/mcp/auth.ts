import { createRemoteJWKSet, jwtVerify, errors as joseErrors, type JWTPayload } from "jose";
import { OAuthError, OAuthErrorCode, type AuthInfo } from "@modelcontextprotocol/server";
import { API_KEY_PREFIX, findApiKey } from "../api-key";
import { mcpConfig } from "./config";
import { db } from "../db";
import { MCP_PERMISSIONS, type Permission } from "../permissions";
import { getAccess, type WorkspaceId } from "../tenancy";

// Resource-server half of MCP authorization (spec 2026-07-28 §Authorization):
// verify the bearer token, check it was issued for this server, and turn it
// into a Principal. The token itself is never forwarded anywhere.

/** A workspace the caller can use over MCP, with what they may do in it. */
export type McpWorkspace = {
  id: WorkspaceId;
  /** "org/workspace": how tools name it, and its dashboard path. */
  ref: string;
  name: string;
  org: string;
  permissions: Permission[];
};

export type Principal = {
  kind: "user" | "key";
  id: string;
  label: string;
  /** OAuth client that obtained the token (users only). */
  clientId?: string;
  workspaces: McpWorkspace[];
  /** Union over workspaces: decides which tools and resources are listed. */
  permissions: Permission[];
};

const mcpOnly = (ps: Permission[]) => ps.filter((p) => MCP_PERMISSIONS.includes(p));
const union = (ws: McpWorkspace[]) => [...new Set(ws.flatMap((w) => w.permissions))];

async function userWorkspaces(userId: string): Promise<McpWorkspace[]> {
  const { workspaces } = await getAccess(userId);
  return workspaces.map((w) => ({ id: w.id, ref: `${w.org.slug}/${w.slug}`, name: w.name, org: w.org.name, permissions: mcpOnly(w.permissions) }));
}

async function keyWorkspace(id: WorkspaceId, scopes: Permission[]): Promise<McpWorkspace[]> {
  const { data, error } = await db().from("workspaces").select("slug, name, organizations!inner(slug, name)").eq("id", id).maybeSingle();
  if (error) throw new Error(`keyWorkspace: ${error.message}`);
  if (!data) return [];
  const org = data.organizations as unknown as { slug: string; name: string };
  return [{ id, ref: `${org.slug}/${data.slug}`, name: data.name as string, org: org.name, permissions: mcpOnly(scopes) }];
}

let jwks: ReturnType<typeof createRemoteJWKSet> | null = null;
const keySet = () => (jwks ??= createRemoteJWKSet(mcpConfig.jwksUrl()));

const reject = (why: string) => new OAuthError(OAuthErrorCode.InvalidToken, why);

/** The `aud` entry naming this server, if any (Supabase adds it via the access-token hook). */
function audienceForThisServer(aud: JWTPayload["aud"]): URL | undefined {
  const server = mcpConfig.serverUrl();
  const match = [aud ?? []].flat().find((a) => URL.canParse(a) && new URL(a).origin === server.origin);
  return match ? new URL(match) : undefined;
}

async function verifyOAuthToken(token: string): Promise<AuthInfo> {
  let payload: JWTPayload;
  try {
    ({ payload } = await jwtVerify(token, keySet(), { issuer: mcpConfig.issuer() }));
  } catch (e) {
    throw reject(e instanceof joseErrors.JWTExpired ? "Token expired" : "Invalid token");
  }
  // Only tokens minted through the OAuth consent flow carry client_id; a plain
  // dashboard session token must not open the MCP server.
  const clientId = typeof payload.client_id === "string" ? payload.client_id : null;
  if (!clientId || !payload.sub || payload.exp === undefined) throw reject("Not an OAuth access token for Argus");

  const workspaces = await userWorkspaces(payload.sub);
  const principal: Principal = {
    kind: "user",
    id: payload.sub,
    label: typeof payload.email === "string" ? payload.email : payload.sub,
    clientId,
    workspaces,
    permissions: union(workspaces),
  };
  return {
    token,
    clientId,
    scopes: principal.permissions,
    expiresAt: payload.exp,
    resource: audienceForThisServer(payload.aud),
    extra: { principal },
  };
}

async function verifyApiKey(token: string): Promise<AuthInfo> {
  const key = await findApiKey(token);
  if (!key) throw reject("Unknown API key");
  const workspaces = await keyWorkspace(key.workspaceId, key.scopes);
  const principal: Principal = {
    kind: "key",
    id: key.id,
    label: `${key.name} (API key)`,
    workspaces,
    permissions: union(workspaces),
  };
  return {
    token,
    clientId: `api-key:${key.id}`,
    scopes: principal.permissions,
    expiresAt: Math.floor(Date.now() / 1000) + mcpConfig.apiKeyValiditySec,
    // Argus keys are only ever valid for Argus.
    resource: mcpConfig.serverUrl(),
    extra: { principal },
  };
}

export const tokenVerifier = {
  verifyAccessToken: (token: string): Promise<AuthInfo> =>
    token.startsWith(API_KEY_PREFIX) ? verifyApiKey(token) : verifyOAuthToken(token),
};

export function principalOf(auth: AuthInfo | undefined): Principal | null {
  return (auth?.extra?.principal as Principal | undefined) ?? null;
}
