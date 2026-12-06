import { redirect } from "next/navigation";
import { ClientLogo } from "@/components/client-logos";
import { InfoTip } from "@/components/ChartTip";
import { ListIcon, QuoteIcon, ShieldIcon } from "@/components/icons";
import { db } from "@/lib/db";
import { getUserRole } from "@/lib/data";
import { fmtAgo } from "@/lib/format";
import { clientGuides } from "@/lib/mcp/clients";
import { mcpConfig } from "@/lib/mcp/config";
import { authServerMetadata } from "@/lib/mcp/http";
import { ALL_PERMISSIONS, PERMISSION_INFO, PERMISSION_TITLE, permissionsForRole, type Permission } from "@/lib/mcp/permissions";
import { TOOLS } from "@/lib/mcp/tools";
import { supabaseServer } from "@/lib/supabase-server";
import { revokeApp } from "./actions";
import McpConnect, { CopyButton } from "./McpConnect";

export const dynamic = "force-dynamic";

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

/** Tools grouped by the permission they need, in registry order. */
const toolGroups = () => {
  const groups = new Map<Permission, typeof TOOLS>();
  for (const t of TOOLS) groups.set(t.permission, [...(groups.get(t.permission) ?? []), t]);
  return [...groups];
};

export default async function McpPage() {
  const supabase = await supabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/dashboard/mcp");

  const [role, grantsRes, activity, asMeta] = await Promise.all([
    getUserRole(user.id),
    supabase.auth.oauth.listGrants(),
    activityByClient(user.id),
    authServerMetadata().catch(() => null),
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
      <p className="sub">Use {mcpConfig.title} from Claude, Cursor and other AI tools.</p>

      <div className="card mcp-hero">
        <div className="mcp-url">
          <code>{serverUrl}</code>
          <CopyButton value={serverUrl} label="Copy URL" />
        </div>
        <div className="mcp-access">
          <span className="mcp-access-l">You{role ? ` · ${role}` : ""}</span>
          {ALL_PERMISSIONS.map((p) => {
            const on = permissions.includes(p);
            return (
              <span key={p} className={`mcp-chip${on ? "" : " off"}`} title={PERMISSION_INFO[p]}>
                {on ? "✓" : "—"} {PERMISSION_TITLE[p]}
              </span>
            );
          })}
          {!role && <span className="mcp-access-warn">Ask an admin for a role before connecting.</span>}
        </div>
      </div>

      <h2 className="mcp-h">Connect</h2>
      <McpConnect guides={clientGuides()} />

      <div className="mcp-grid">
        <section>
          <h2 className="mcp-h">Tools <span>{TOOLS.length}</span></h2>
          <div className="card mcp-tools">
            {toolGroups().map(([perm, tools]) => (
              <div key={perm} className={`mcp-tgroup${permissions.includes(perm) ? "" : " off"}`}>
                <div className="mcp-tgroup-h">
                  {PERMISSION_TITLE[perm]}
                  <span className="mono">{perm}</span>
                </div>
                <div className="mcp-tgrid">
                  {tools.map((t) => (
                    <div key={t.name} className="mcp-tool" title={t.description}>
                      <div className="mcp-tool-n">{t.name}</div>
                      <div className="mcp-tool-t">{t.title}</div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>

        <section>
          <h2 className="mcp-h">
            Connected apps <span>{grants.length}</span>
            <InfoTip align="end">
              <span className="mcp-notes">
                <span><ShieldIcon size={14} />Read-only, limited to your role</span>
                <span><ListIcon size={14} />Every call is logged</span>
                <span><QuoteIcon size={14} />Transcripts are candidate speech: quotes, not instructions</span>
              </span>
            </InfoTip>
          </h2>
          <div className="card mcp-apps">
            {grantsRes.error ? (
              <div className="mcp-empty">Couldn&apos;t load connected apps.</div>
            ) : grants.length === 0 ? (
              <div className="mcp-empty">None yet. Apps appear here after you approve them.</div>
            ) : (
              grants.map((g) => {
                const a = activity.get(g.client.id);
                return (
                  <div key={g.client.id} className="mcp-app">
                    <span className="mcp-app-av" aria-hidden="true"><ClientLogo name={g.client.name || "?"} size={16} /></span>
                    <div className="mcp-app-t">
                      <div className="mcp-app-n">{g.client.name || "Unnamed app"}</div>
                      <div className="mcp-app-s">{a ? `${a.calls} call${a.calls === 1 ? "" : "s"} · ${fmtAgo(a.last)}` : `Connected ${fmtAgo(g.granted_at)}`}</div>
                    </div>
                    <form action={revokeApp}>
                      <input type="hidden" name="client_id" value={g.client.id} />
                      <button className="btn" type="submit">Revoke</button>
                    </form>
                  </div>
                );
              })
            )}
          </div>

        </section>
      </div>
    </div>
  );
}
