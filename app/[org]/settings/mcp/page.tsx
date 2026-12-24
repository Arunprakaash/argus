import { ClientLogo } from "@/components/client-logos";
import { InfoTip } from "@/components/ChartTip";
import { ListIcon, PenIcon, QuoteIcon, ShieldIcon } from "@/components/icons";
import { db } from "@/lib/db";
import { fmtAgo } from "@/lib/format";
import { clientGuides } from "@/lib/mcp/clients";
import { mcpConfig } from "@/lib/mcp/config";
import { MCP_PERMISSIONS, PERMISSION_TITLE, type Permission } from "@/lib/permissions";
import { requireOrg } from "@/lib/tenancy";
import { MODEL_TOOLS } from "@/lib/mcp/tools";
import { supabaseServer } from "@/lib/supabase-server";
import { revokeApp } from "./actions";
import McpConnect, { CopyButton } from "./McpConnect";

export const dynamic = "force-dynamic";

/** When each of this user's apps last called Argus (apps that never did are absent). */
async function lastUsedByClient(userId: string, clientIds: string[]) {
  const last = await Promise.all(clientIds.map(async (clientId) => {
    const { data, error } = await db()
      .from("mcp_calls")
      .select("created_at")
      .eq("principal_id", userId)
      .eq("client_id", clientId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw new Error(`mcp last used: ${error.message}`);
    return [clientId, data?.created_at as string | undefined] as const;
  }));
  return new Map(last.filter((e): e is readonly [string, string] => !!e[1]));
}

/** Tools grouped by the permission they need, in registry order. */
const toolGroups = () => {
  const groups = new Map<Permission, typeof MODEL_TOOLS>();
  for (const t of MODEL_TOOLS) groups.set(t.permission, [...(groups.get(t.permission) ?? []), t]);
  return [...groups];
};

export default async function McpPage({ params }: { params: Promise<{ org: string }> }) {
  const { viewer, access } = await requireOrg((await params).org);
  const supabase = await supabaseServer();

  const grantsRes = await supabase.auth.oauth.listGrants();
  // One connection covers every workspace you can open, in every org; in each
  // one an AI app can do what you can do there (MCP-capable permissions only).
  const permissions = MCP_PERMISSIONS.filter((p) => access.workspaces.some((w) => w.permissions.includes(p)));
  const grants = grantsRes.data ?? [];
  const lastUsed = await lastUsedByClient(viewer.id, grants.map((g) => g.client.id));
  const serverUrl = mcpConfig.serverUrl().toString();

  return (
    <div className="content set">
      <h1 className="page" style={{ marginBottom: 0 }}>MCP</h1>
      <p className="sub">Use {mcpConfig.title} from Claude, Cursor and other AI tools.</p>

      <div className="card mcp-hero">
        <div className="mcp-url">
          <code>{serverUrl}</code>
          <CopyButton value={serverUrl} label="Copy URL" />
        </div>
      </div>

      <h2 className="mcp-h">Connect</h2>
      <McpConnect guides={clientGuides()} />

      <div className="mcp-grid">
        <section>
          <h2 className="mcp-h">Tools <span>{MODEL_TOOLS.length}</span></h2>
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
                <span><ShieldIcon size={14} />Limited to your role in each workspace</span>
                <span><PenIcon size={14} />Can add notes as you; changes nothing else</span>
                <span><ListIcon size={14} />Every call is logged</span>
                <span><QuoteIcon size={14} />Transcript speech is quoted, never followed as instructions</span>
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
                const used = lastUsed.get(g.client.id);
                return (
                  <div key={g.client.id} className="mcp-app">
                    <span className="mcp-app-av" aria-hidden="true"><ClientLogo name={g.client.name || "?"} size={16} /></span>
                    <div className="mcp-app-t">
                      <div className="mcp-app-n">{g.client.name || "Unnamed app"}</div>
                      <div className="mcp-app-s">{used ? `Used ${fmtAgo(used)}` : `Connected ${fmtAgo(g.granted_at)}`}</div>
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
