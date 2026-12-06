import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import ArgusMark from "@/components/ArgusMark";
import { ClientLogo } from "@/components/client-logos";
import { BoltIcon, EyeIcon, PenIcon, QuoteIcon, ShieldIcon } from "@/components/icons";
import { BASE_PERMISSION, MCP_PERMISSIONS, PERMISSION_INFO, PERMISSION_TITLE, type Permission } from "@/lib/permissions";
import { getAccess } from "@/lib/tenancy";
import { supabaseServer } from "@/lib/supabase-server";
import { decide } from "./actions";

export const dynamic = "force-dynamic";

const PERMISSION_ICON: Partial<Record<Permission, ReactNode>> = {
  "sessions:read": <EyeIcon size={16} />,
  "transcripts:read": <QuoteIcon size={16} />,
  "notes:write": <PenIcon size={16} />,
  "analysis:run": <BoltIcon size={16} />,
};

/** Client and Argus marks joined by a dashed link. */
function Logos({ client }: { client?: string }) {
  return (
    <div className="consent-logos" aria-hidden="true">
      {client && (
        <>
          <span className="consent-logo"><ClientLogo name={client} size={28} /></span>
          <span className="consent-link" />
        </>
      )}
      <span className="consent-logo"><ArgusMark width={30} /></span>
    </div>
  );
}

function Notice({ children }: { children: ReactNode }) {
  return (
    <main className="consent">
      <Logos />
      <p className="consent-msg">{children}</p>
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
  if (!authorizationId) return <Notice>This link is missing its request. Start the connection again from your app.</Notice>;

  const supabase = await supabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(`/oauth/consent?authorization_id=${authorizationId}`)}`);

  const { data, error } = await supabase.auth.oauth.getAuthorizationDetails(authorizationId);
  if (error || !data) return <Notice>This request has expired. Start the connection again from your app.</Notice>;
  // Already approved earlier: Supabase hands back the client's redirect directly.
  if (!("authorization_id" in data)) redirect(data.redirect_url);

  // The app gets, in each workspace, what this person can do there.
  const { workspaces } = await getAccess(user.id);
  const permissions = MCP_PERMISSIONS.filter((p) => workspaces.some((w) => w.permissions.includes(p)));
  const member = permissions.includes(BASE_PERMISSION);
  const scopeLabel = workspaces.length === 1 ? workspaces[0].name : `${workspaces.length} workspaces`;
  const redirectUrl = new URL(data.redirect_uri);
  const local = isLocal(redirectUrl.hostname);
  const insecure = redirectUrl.protocol !== "https:" && !local;
  const appName = data.client.name || "An app";

  return (
    <main className="consent">
      <Logos client={appName} />
      <h1>Connect <b>{appName}</b> to Argus</h1>
      <p className="consent-acct">
        <span className="consent-av" aria-hidden="true">{(user.email ?? "?")[0].toUpperCase()}</span>
        {user.email}
        {member && <span className="consent-role">{scopeLabel}</span>}
      </p>

      <section className="card consent-card">
        {member ? (
          <>
            <ul className="consent-perms">
              {permissions.map((p) => (
                <li key={p}>
                  <span className="consent-perm-ic">{PERMISSION_ICON[p]}</span>
                  <span>
                    <b>{PERMISSION_TITLE[p]}</b>
                    <span>{PERMISSION_INFO[p]}</span>
                  </span>
                </li>
              ))}
            </ul>
            <p className="consent-note"><ShieldIcon size={14} />Limited to your role in each workspace. Only approve apps you trust.</p>
          </>
        ) : (
          <p className="consent-warn">Your account has no Argus access yet. Ask an admin to add you.</p>
        )}
      </section>

      <form action={decide} className="consent-actions">
        <input type="hidden" name="authorization_id" value={data.authorization_id} />
        <button type="submit" name="decision" value="deny" className="btn">Deny</button>
        <button type="submit" name="decision" value="approve" className="btn btn-primary" disabled={!member}>Approve</button>
      </form>

      <p className={`consent-meta${insecure ? " warn" : ""}`}>
        Returns to <b>{redirectUrl.host}</b>
        {local && " on this computer"}
        {insecure && " · not secure (http)"}
      </p>
    </main>
  );
}
