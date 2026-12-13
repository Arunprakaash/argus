import { db } from "@/lib/db";
import { mcpConfig } from "@/lib/mcp/config";
import { displayName, fmtAgo } from "@/lib/format";
import { TOOLS } from "@/lib/mcp/tools";

// What each connected app has done with this person's access, from the MCP
// audit log (mcp_calls).

export type AppCall = {
  id: string;
  tool: string;
  toolTitle: string;
  ok: boolean;
  ms: number;
  ago: string;
  /** The session the call was about, when there was one. */
  session: { href: string; label: string } | null;
  /** The workspace it ran in, when there was one. */
  workspace: string | null;
};

export type AppActivity = { calls: number; lastAgo: string; recent: AppCall[] };

const since = () => new Date(Date.now() - mcpConfig.activityDays * 86_400_000).toISOString();
const toolTitle = new Map(TOOLS.map((t) => [t.name, t.title]));

type CallRow = {
  id: string;
  tool: string;
  ok: boolean;
  ms: number;
  created_at: string;
  session_id: string | null;
  sessions: { candidate_name: string | null } | null;
  workspaces: { slug: string; name: string; organizations: { slug: string } } | null;
};

async function recentCalls(userId: string, clientId: string): Promise<AppCall[]> {
  const { data, error } = await db()
    .from("mcp_calls")
    .select("id, tool, ok, ms, created_at, session_id, sessions(candidate_name), workspaces(slug, name, organizations(slug))")
    .eq("principal_id", userId)
    .eq("client_id", clientId)
    .gte("created_at", since())
    .order("created_at", { ascending: false })
    .limit(mcpConfig.activityShown);
  if (error) throw new Error(`mcp recent calls: ${error.message}`);
  const now = Date.now();
  return ((data ?? []) as unknown as CallRow[]).map((r) => {
    const ws = r.workspaces;
    const wsPath = ws ? `/${ws.organizations.slug}/${ws.slug}` : null;
    return {
      id: r.id,
      tool: r.tool,
      toolTitle: toolTitle.get(r.tool) ?? r.tool,
      ok: r.ok,
      ms: Math.round(r.ms),
      ago: fmtAgo(r.created_at, now),
      session: r.session_id && wsPath
        ? { href: `${wsPath}/sessions/${r.session_id}`, label: displayName(r.sessions?.candidate_name) ?? "Session" }
        : null,
      workspace: ws?.name ?? null,
    };
  });
}

/** Call counts per app over the activity window. */
async function callCounts(userId: string) {
  const { data, error } = await db()
    .from("mcp_calls")
    .select("client_id, created_at")
    .eq("principal_id", userId)
    .gte("created_at", since())
    .order("created_at", { ascending: false });
  if (error) throw new Error(`mcp activity: ${error.message}`);
  const counts = new Map<string, { calls: number; last: string }>();
  for (const r of data ?? []) {
    if (!r.client_id) continue;
    const c = counts.get(r.client_id);
    if (c) c.calls++;
    else counts.set(r.client_id, { calls: 1, last: r.created_at });
  }
  return counts;
}

/** Activity per connected app (by OAuth client id); apps with no calls are absent. */
export async function activityByApp(userId: string, clientIds: string[]): Promise<Map<string, AppActivity>> {
  const counts = await callCounts(userId);
  const active = clientIds.filter((id) => counts.has(id));
  const recent = await Promise.all(active.map((id) => recentCalls(userId, id)));
  return new Map(active.map((id, i) => {
    const c = counts.get(id)!;
    return [id, { calls: c.calls, lastAgo: fmtAgo(c.last), recent: recent[i] }];
  }));
}
