import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { getUserRole } from "@/lib/data";
import { BASE_PERMISSION, PERMISSION_INFO, permissionsForRole } from "@/lib/mcp/permissions";
import { supabaseServer } from "@/lib/supabase-server";
import { decide } from "./actions";

export const dynamic = "force-dynamic";

function Shell({ children }: { children: ReactNode }) {
  return (
    <main className="consent">
      <h1>Argus</h1>
      {children}
    </main>
  );
}

const isLocal = (host: string) => ["localhost", "127.0.0.1", "[::1]"].includes(host);

/**
 * OAuth consent for MCP clients (Supabase Auth "Authorization Path").
 * Supabase sends the browser here with ?authorization_id=…
 */
export default async function ConsentPage({ searchParams }: { searchParams: Promise<{ authorization_id?: string }> }) {
  const { authorization_id: authorizationId } = await searchParams;
  if (!authorizationId) return <Shell><p className="muted">This link is missing its authorization request. Start the connection again from your app.</p></Shell>;

  const supabase = await supabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(`/oauth/consent?authorization_id=${authorizationId}`)}`);

  const { data, error } = await supabase.auth.oauth.getAuthorizationDetails(authorizationId);
  if (error || !data) return <Shell><p className="muted">This authorization request has expired or isn’t valid. Start the connection again from your app.</p></Shell>;
  // Already approved earlier: Supabase hands back the client's redirect directly.
  if (!("authorization_id" in data)) redirect(data.redirect_url);

  const permissions = permissionsForRole(await getUserRole(user.id));
  const member = permissions.includes(BASE_PERMISSION);
  const redirectUrl = new URL(data.redirect_uri);
  const appName = data.client.name || "An app";

  return (
    <Shell>
      <section className="card consent-card">
        <div className="card-b">
          <h2><b>{appName}</b> wants to use Argus as {user.email}</h2>
          {member ? (
            <>
              <p className="muted">It will be able to:</p>
              <ul className="consent-list">
                {permissions.map((p) => <li key={p}>{PERMISSION_INFO[p]}</li>)}
              </ul>
              <p className="consent-note">Transcripts include what candidates said. Only approve apps you trust.</p>
            </>
          ) : (
            <p className="consent-warn">Your account doesn’t have Argus access, so you can’t approve this. Ask an Argus admin to add you.</p>
          )}
          <p className="consent-meta">
            After you decide, you’ll go back to <b>{redirectUrl.host}</b>
            {isLocal(redirectUrl.hostname) && " (an app on this computer)"}
            {redirectUrl.protocol !== "https:" && !isLocal(redirectUrl.hostname) && <span className="consent-warn-inline"> — not a secure (https) address</span>}.
          </p>
          <form action={decide} className="consent-actions">
            <input type="hidden" name="authorization_id" value={data.authorization_id} />
            <button type="submit" name="decision" value="deny" className="btn">Deny</button>
            <button type="submit" name="decision" value="approve" className="btn btn-primary" disabled={!member}>Approve</button>
          </form>
        </div>
      </section>
    </Shell>
  );
}
