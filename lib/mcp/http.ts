import {
  createMcpHandler,
  getOAuthProtectedResourceMetadataUrl,
  oauthMetadataResponse,
  originValidationResponse,
  requireBearerAuth,
  type OAuthMetadata,
} from "@modelcontextprotocol/server";
import { principalOf, tokenVerifier } from "./auth";
import { mcpConfig } from "./config";
import { BASE_PERMISSION } from "../permissions";
import { buildServer } from "./server";

// Web-standard pieces the Next.js routes plug in. Built lazily so env vars are
// read at request time, not at build time.

let handler: ReturnType<typeof createMcpHandler> | null = null;
let gate: ReturnType<typeof requireBearerAuth> | null = null;

const mcpHandler = () =>
  (handler ??= createMcpHandler(buildServer, {
    // Nothing streams mid-call, so 2026-07-28 requests get one JSON body. The
    // SDK's 2025-era stateless fallback always answers as SSE, which clients accept.
    responseMode: "json",
    onerror: (e) => console.error("mcp:", e.message),
  }));

const bearerGate = () =>
  (gate ??= requireBearerAuth({
    verifier: tokenVerifier,
    resourceMetadataUrl: getOAuthProtectedResourceMetadataUrl(mcpConfig.serverUrl()),
    expectedResource: mcpConfig.serverUrl(),
  }));

// Argus permissions are not OAuth scopes: Supabase only issues openid/email/
// profile/phone, so we never advertise or challenge for them. A signed-in user
// without an Argus role is refused plainly instead of being sent to re-auth.
const notMember = () =>
  Response.json(
    { jsonrpc: "2.0", id: null, error: { code: -32001, message: "This account has no Argus access. Ask an Argus admin to add you." } },
    { status: 403 },
  );

/** POST /api/mcp — Origin check (DNS rebinding), bearer token, membership, then MCP. */
export async function serveMcp(request: Request): Promise<Response> {
  const badOrigin = originValidationResponse(request, [new URL(mcpConfig.appUrl()).hostname]);
  if (badOrigin) return badOrigin;
  const auth = await bearerGate()(request);
  if (auth instanceof Response) return auth;
  if (!principalOf(auth)?.permissions.includes(BASE_PERMISSION)) return notMember();
  return mcpHandler().fetch(request, { authInfo: auth });
}

/** Supabase's RFC 8414 metadata, cached for the configured list TTL. */
export async function authServerMetadata(): Promise<OAuthMetadata | null> {
  const res = await fetch(mcpConfig.authServerMetadataUrl(), { next: { revalidate: mcpConfig.cache.listsMs / 1000 } });
  return res.ok ? ((await res.json()) as OAuthMetadata) : null;
}

/** /.well-known/oauth-protected-resource[/api/mcp] and /.well-known/oauth-authorization-server. */
export async function serveWellKnown(request: Request): Promise<Response> {
  const oauthMetadata = await authServerMetadata();
  if (!oauthMetadata) return Response.json({ error: "authorization server unavailable" }, { status: 503 });
  return (
    oauthMetadataResponse(request, {
      oauthMetadata,
      resourceServerUrl: mcpConfig.serverUrl(),
      resourceName: mcpConfig.title,
    }) ?? new Response("Not found", { status: 404 })
  );
}
