import { after } from "next/server";
import { db } from "../db";
import { mcpConfig } from "./config";
import { rateLimited } from "./errors";
import type { Principal } from "./auth";

// Every MCP tool call is logged to public.mcp_calls; the same rows drive the
// per-caller rate limit, so there is one source for "who called what".

export type CallRecord = {
  principal: Principal;
  tool: string;
  workspaceId?: string;
  sessionId?: string;
  ok: boolean;
  ms: number;
};

export async function assertWithinRateLimit(principal: Principal): Promise<void> {
  const since = new Date(Date.now() - 60_000).toISOString();
  const { count, error } = await db()
    .from("mcp_calls")
    .select("id", { count: "exact", head: true })
    .eq("principal_id", principal.id)
    .gte("created_at", since);
  if (error) throw new Error(`mcp rate limit: ${error.message}`);
  if ((count ?? 0) >= mcpConfig.rateLimitPerMinute) throw rateLimited(mcpConfig.rateLimitPerMinute);
}

/** Written after the response is sent; a failed insert never fails the call. */
export function recordCall(c: CallRecord): void {
  after(async () => {
    const { error } = await db().from("mcp_calls").insert({
      principal_kind: c.principal.kind,
      principal_id: c.principal.id,
      principal_label: c.principal.label,
      client_id: c.principal.clientId ?? null,
      tool: c.tool,
      workspace_id: c.workspaceId ?? null,
      session_id: c.sessionId ?? null,
      ok: c.ok,
      ms: Math.round(c.ms),
    });
    if (error) console.error("mcp audit:", error.message);
  });
}
