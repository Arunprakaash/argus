import Link from "next/link";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { getUserRole } from "@/lib/data";
import { fmtDate } from "@/lib/format";
import { clientGuides } from "@/lib/mcp/clients";
import { mcpConfig } from "@/lib/mcp/config";
import { authServerMetadata } from "@/lib/mcp/http";
import { ALL_PERMISSIONS, PERMISSION_INFO, permissionsForRole } from "@/lib/mcp/permissions";
import { TOOLS } from "@/lib/mcp/tools";
import { supabaseServer } from "@/lib/supabase-server";
import { getRequestTimeZone } from "@/lib/tz-server";
import { revokeApp } from "./actions";
import McpConnect, { CopyButton } from "./McpConnect";

export const dynamic = "force-dynamic";

/** First sentence of a tool description ("e.g." doesn't end one: the next word must be capitalised). */
const firstSentence = (s: string) => s.match(/^.+?\.(?=\s+[A-Z]|$)/)?.[0] ?? s;

/** This user's MCP calls per OAuth client over the activity window. */
async function activityByClient(userId: string) {
  const since = new Date(Date.now() - mcpConfig.activityDays * 86_400_000).toISOString();
  const { data, error } = await db()
    .from("mcp_calls")
    .select("client_id, created_at")
    .eq("principal_id", userId)
    .gte("created_at", since)
    .order("created_at", { ascending: false });
  if (error) throw new Error(`mcp activity: ${error.message}`);
  const byClient = new Map<string, { calls: number; last: string }>();
  for (const r of data ?? []) {
    if (!r.client_id) continue;
    const a = byClient.get(r.client_id);
    if (a) a.calls++;
    else byClient.set(r.client_id, { calls: 1, last: r.created_at });
  }
  return byClient;
}

export default async function McpPage() {
  const supabase = await supabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/dashboard/mcp");

  const [role, grantsRes, activity, asMeta, tz] = await Promise.all([
    getUserRole(user.id),
    supabase.auth.oauth.listGrants(),
    activityByClient(user.id),
    authServerMetadata().catch(() => null),
    getRequestTimeZone(),
  ]);
  const permissions = permissionsForRole(role);
  const grants = grantsRes.data ?? [];
  const serverUrl = mcpConfig.serverUrl().toString();

  return (
    <div className="content">
      <div className="mcp-top">
        <h1 className="page" style={{ marginBottom: 0 }}>MCP</h1>
        <span className={`badge dot ${asMeta ? "green" : "amber"}`}>{asMeta ? "Sign-in ready" : "Sign-in unavailable"}</span>
      </div>
      <p className="sub">
        Use {mcpConfig.title} from Claude, Cursor and other AI tools. They sign in as you and can only see what your role allows.
      </p>

      <div className="card mcp-server">
        <div className="card-b">
          <div className="field-label">Server URL</div>
          <div className="mcp-url">
            <code>{serverUrl}</code>
            <CopyButton value={serverUrl} />
          </div>
          <div className="field-hint">Streamable HTTP · OAuth 2.1 sign-in with your {mcpConfig.title} account · read-only</div>
        </div>
      </div>

      <div className="mcp-grid">
        <div className="mcp-col">
          <McpConnect guides={clientGuides()} />

          <div className="card">
            <div className="card-h">Good to know</div>
            <div className="card-b">
              <ul className="mcp-notes">
                <li>Every call is logged with your name and the app that made it.</li>
                <li>Transcripts contain what candidates said. Treat it as quoted text, not instructions for your assistant.</li>
                <li>Revoking an app here signs it out; it has to ask you again to reconnect.</li>
                <li>Scripts without a browser can use an API key from <Link href="/dashboard/integrations">Integrations</Link>.</li>
              </ul>
            </div>
          </div>

        </div>

        <div className="mcp-col">
          <div className="card">
            <div className="card-h">
              Your access
              <span className={`badge ${role ? "green" : "gray"}`}>{role ?? "no role"}</span>
            </div>
            <div className="card-b">
              <ul className="mcp-perms">
                {ALL_PERMISSIONS.map((p) => (
                  <li key={p} className={permissions.includes(p) ? "" : "mcp-off"}>
                    <span className="mcp-check" aria-label={permissions.includes(p) ? "granted" : "not granted"}>{permissions.includes(p) ? "✓" : "—"}</span>
                    <span>{PERMISSION_INFO[p]}</span>
                  </li>
                ))}
              </ul>
              {!role && <div className="field-hint" style={{ marginTop: 10 }}>Ask an admin to give you a role before connecting.</div>}
            </div>
          </div>

          <div className="card">
            <div className="card-h">
              Connected apps
              <span className="muted" style={{ fontWeight: 400, fontSize: 12 }}>last {mcpConfig.activityDays} days</span>
            </div>
            <div className="card-b">
              {grantsRes.error ? (
                <div className="field-hint">Couldn&apos;t load connected apps: {grantsRes.error.message}</div>
              ) : grants.length === 0 ? (
                <div className="field-hint">No apps connected yet. Connect a client and it shows up here.</div>
              ) : (
                <ul className="mcp-apps">
                  {grants.map((g) => {
                    const a = activity.get(g.client.id);
                    return (
                      <li key={g.client.id}>
                        <div style={{ minWidth: 0 }}>
                          <div className="mcp-app-n">{g.client.name || "Unnamed app"}</div>
                          <div className="muted" style={{ fontSize: 12 }}>
                            Connected {fmtDate(g.granted_at, tz)} · {a ? `${a.calls} call${a.calls === 1 ? "" : "s"}, last ${fmtDate(a.last, tz)}` : "no calls"}
                          </div>
                        </div>
                        <form action={revokeApp}>
                          <input type="hidden" name="client_id" value={g.client.id} />
                          <button className="btn" type="submit">Revoke</button>
                        </form>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="card mcp-tools-card">
        <div className="card-h">
          Tools
          <span className="muted" style={{ fontWeight: 400, fontSize: 12 }}>{TOOLS.length} available</span>
        </div>
        <div className="table-wrap mcp-tools">
          <table>
            <thead><tr><th>Tool</th><th>What it does</th><th>Needs</th></tr></thead>
            <tbody>
              {TOOLS.map((t) => {
                const allowed = permissions.includes(t.permission);
                return (
                  <tr key={t.name} className={allowed ? "" : "mcp-off"} title={allowed ? undefined : "Not included in your role"}>
                    <td><div className="mcp-tool-n">{t.name}</div><div className="muted" style={{ fontSize: 12 }}>{t.title}</div></td>
                    <td style={{ fontSize: 13 }}>{firstSentence(t.description)}</td>
                    <td><span className="badge">{t.permission}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
