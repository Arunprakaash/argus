"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Sheet from "@/components/Sheet";
import { CopyIcon, MailIcon, PlusIcon } from "@/components/icons";
import { displayName, initials } from "@/lib/people";
import { ORG_ROLES, ROLE_INFO, WORKSPACE_ROLES, WORKSPACE_ROLE_INFO, type OrgRole, type WorkspaceRole } from "@/lib/permissions";
import type { OrgMember, PendingInvitation } from "@/lib/org-admin";
import {
  inviteMembers, removeMember, resendInvitation, revokeInvitation, setOrgRole, setWorkspaceRole,
  type InviteOutcome,
} from "../actions";

type Ws = { id: string; name: string };
type Msg = { err: boolean; text: string } | null;

const seesEverything = (role: OrgRole) => role === "owner" || role === "admin";

export default function MembersClient({
  orgId, viewerId, canMembers, canOwners, members, invitations, workspaces,
}: {
  orgId: string;
  viewerId: string;
  canMembers: boolean;
  canOwners: boolean;
  members: OrgMember[];
  invitations: PendingInvitation[];
  workspaces: Ws[];
}) {
  const router = useRouter();
  const [inviting, setInviting] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const [link, setLink] = useState<{ email: string; url: string; sent: boolean } | null>(null);

  async function run(p: Promise<{ ok: true } | { ok: false; error: string }>, done?: string) {
    setMsg(null);
    const r = await p;
    if (!r.ok) return setMsg({ err: true, text: r.error });
    if (done) setMsg({ err: false, text: done });
    router.refresh();
  }

  const roleOptions = (current: OrgRole) => ORG_ROLES.filter((r) => canOwners || (r !== "owner" && current !== "owner") || r === current);

  return (
    <>
      {msg && <p className={`set-msg${msg.err ? " err" : ""}`} style={{ margin: "0 0 12px" }}>{msg.text}</p>}

      <section className="set-sec">
        <div className="ig-sec-h">
          <h2>{members.length} {members.length === 1 ? "person" : "people"}</h2>
          {canMembers && (
            <button type="button" className="btn btn-primary" onClick={() => setInviting(true)}><PlusIcon size={14} /> Invite people</button>
          )}
        </div>
        <div className="card">
          {members.map((m) => {
            const you = m.id === viewerId;
            const ownerLocked = m.role === "owner" && !canOwners;
            return (
              <div key={m.id} className="set-row">
                <div className="set-who">
                  <span className="set-av" aria-hidden>{m.avatarUrl ? <img src={m.avatarUrl} alt="" /> : initials(m)}</span>
                  <span>
                    <b>{displayName(m)}{you && <span className="muted" style={{ fontWeight: 400 }}> · you</span>}</b>
                    <small>{m.email}</small>
                  </span>
                </div>
                <div className="set-ctl">
                  {canMembers && !ownerLocked ? (
                    <select className="set-sel" aria-label={`Role of ${displayName(m)}`} value={m.role}
                      onChange={(e) => run(setOrgRole(orgId, m.id, e.target.value))}>
                      {roleOptions(m.role).map((r) => <option key={r} value={r}>{ROLE_INFO[r].title}</option>)}
                    </select>
                  ) : (
                    <span className="badge">{ROLE_INFO[m.role].title}</span>
                  )}
                  {canMembers && !you && !ownerLocked && (
                    <button type="button" className="btn btn-danger" onClick={() => {
                      if (window.confirm(`Remove ${displayName(m)} from the organization?`)) run(removeMember(orgId, m.id), `${displayName(m)} removed.`);
                    }}>Remove</button>
                  )}
                </div>
                {workspaces.length > 0 && (
                  <div style={{ gridColumn: "1 / -1" }}>
                    {seesEverything(m.role) ? (
                      <span className="field-hint">All workspaces, as admin</span>
                    ) : (
                      <WorkspaceGrants
                        workspaces={workspaces}
                        grants={m.grants}
                        editable={canMembers}
                        onChange={(wsId, role) => run(setWorkspaceRole(orgId, m.id, wsId, role))}
                      />
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {canMembers && (
        <section className="set-sec">
          <div className="ig-sec-h"><h2>Pending invitations</h2></div>
          {link && (
            <div className="card" style={{ marginBottom: 12 }}>
              <div className="card-b field-group">
                <span className="field-hint">{link.sent ? `Emailed a new link to ${link.email}.` : `Email isn't set up (RESEND_API_KEY). Send ${link.email} this link:`}</span>
                <CopyLink url={link.url} />
              </div>
            </div>
          )}
          <div className="card">
            {invitations.length === 0 && <div className="set-empty">No open invitations.</div>}
            {invitations.map((i) => (
              <div key={i.id} className="set-row">
                <div className="set-who">
                  <span className="set-av" aria-hidden><MailIcon size={14} /></span>
                  <span>
                    <b>{i.email}</b>
                    <small>
                      {ROLE_INFO[i.role].title}
                      {i.role === "member" && ` · ${Object.keys(i.grants).length} workspace${Object.keys(i.grants).length === 1 ? "" : "s"}`}
                      {i.invitedBy && ` · invited by ${i.invitedBy}`}
                      {" · "}{i.expired ? "expired" : `expires ${new Date(i.expiresAt).toLocaleDateString()}`}
                    </small>
                  </span>
                </div>
                <div className="set-ctl">
                  <button type="button" className="btn" onClick={async () => {
                    setMsg(null);
                    const r = await resendInvitation(orgId, i.id);
                    if (!r.ok) return setMsg({ err: true, text: r.error });
                    setLink({ email: i.email, url: r.link, sent: r.sent });
                    router.refresh();
                  }}>{i.expired ? "Renew" : "Resend"}</button>
                  <button type="button" className="btn btn-danger" onClick={() => run(revokeInvitation(orgId, i.id), `Invitation for ${i.email} revoked.`)}>Revoke</button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {inviting && (
        <InviteSheet
          orgId={orgId}
          canOwners={canOwners}
          workspaces={workspaces}
          onClose={() => { setInviting(false); router.refresh(); }}
        />
      )}
    </>
  );
}

function WorkspaceGrants({ workspaces, grants, editable, onChange }: {
  workspaces: Ws[];
  grants: Record<string, WorkspaceRole>;
  editable: boolean;
  onChange: (workspaceId: string, role: WorkspaceRole | null) => void;
}) {
  return (
    <div className="set-grants">
      {workspaces.map((w) => (
        <WorkspaceRoleRow key={w.id} name={w.name} role={grants[w.id] ?? null} editable={editable} onChange={(r) => onChange(w.id, r)} />
      ))}
    </div>
  );
}

function WorkspaceRoleRow({ name, role, editable, onChange }: { name: string; role: WorkspaceRole | null; editable: boolean; onChange: (r: WorkspaceRole | null) => void }) {
  return (
    <>
      <span className={role ? "" : "muted"}>{name}</span>
      {editable ? (
        <select className="set-sel" aria-label={`Access to ${name}`} value={role ?? ""} onChange={(e) => onChange((e.target.value || null) as WorkspaceRole | null)}>
          <option value="">No access</option>
          {WORKSPACE_ROLES.map((r) => <option key={r} value={r}>{WORKSPACE_ROLE_INFO[r].title}</option>)}
        </select>
      ) : (
        <span className="muted">{role ? WORKSPACE_ROLE_INFO[role].title : "No access"}</span>
      )}
    </>
  );
}

function CopyLink({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="ig-key">
      <code>{url}</code>
      <button type="button" className="btn" onClick={async () => { await navigator.clipboard.writeText(url); setCopied(true); }}>
        <CopyIcon size={14} /> {copied ? "Copied" : "Copy"}
      </button>
    </div>
  );
}

const OUTCOME: Record<InviteOutcome["status"], string> = {
  sent: "Invitation emailed",
  link: "Email isn't set up: send this link",
  member: "Already a member",
  invalid: "Not a valid email address",
};

function InviteSheet({ orgId, canOwners, workspaces, onClose }: { orgId: string; canOwners: boolean; workspaces: Ws[]; onClose: () => void }) {
  const [emails, setEmails] = useState("");
  const [role, setRole] = useState<OrgRole>("member");
  const [grants, setGrants] = useState<Record<string, WorkspaceRole>>(() =>
    workspaces.length === 1 ? { [workspaces[0].id]: "reviewer" } : {},
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<InviteOutcome[] | null>(null);

  async function send() {
    setBusy(true);
    setError(null);
    const r = await inviteMembers(orgId, {
      emails,
      role,
      grants: Object.entries(grants).map(([workspaceId, role]) => ({ workspaceId, role })),
    });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setResults(r.results);
  }

  const roles = ORG_ROLES.filter((r) => canOwners || r !== "owner").slice().reverse();

  return (
    <Sheet
      open
      onClose={onClose}
      title="Invite people"
      icon={<MailIcon size={18} />}
      footer={
        <>
          {error && <span className="set-msg err">{error}</span>}
          <span className="grow" />
          {results ? (
            <button type="button" className="btn btn-primary" onClick={onClose}>Done</button>
          ) : (
            <>
              <button type="button" className="btn" onClick={onClose}>Cancel</button>
              <button type="button" className="btn btn-primary" onClick={send} disabled={busy || !emails.trim()}>{busy ? "Inviting…" : "Send invitations"}</button>
            </>
          )}
        </>
      }
    >
      {results ? (
        <div className="field-group" style={{ gap: 14 }}>
          {results.map((r) => (
            <div key={r.email} className="field-group">
              <b style={{ fontSize: 13 }}>{r.email}</b>
              <span className="field-hint">{OUTCOME[r.status]}</span>
              {r.status === "link" && r.link && <CopyLink url={r.link} />}
            </div>
          ))}
        </div>
      ) : (
        <div className="field-group" style={{ gap: 18 }}>
          <label className="field-group">
            <span className="field-label">Email addresses</span>
            <textarea className="inp" rows={3} placeholder="name@company.com, another@company.com" value={emails} onChange={(e) => setEmails(e.target.value)} />
            <span className="field-hint">Only these addresses can use the invitation. Links expire after a week.</span>
          </label>
          <div className="field-group">
            <span className="field-label">Role</span>
            <div>
              {roles.map((r) => (
                <label key={r} className="ig-radio">
                  <input type="radio" name="role" checked={role === r} onChange={() => setRole(r)} />
                  <span><b>{ROLE_INFO[r].title}</b><span className="muted">{ROLE_INFO[r].info}</span></span>
                </label>
              ))}
            </div>
          </div>
          {role === "member" && workspaces.length > 0 && (
            <div className="field-group">
              <span className="field-label">Workspaces</span>
              <WorkspaceGrants
                workspaces={workspaces}
                grants={grants}
                editable
                onChange={(id, r) => setGrants((g) => {
                  const next = { ...g };
                  if (r) next[id] = r; else delete next[id];
                  return next;
                })}
              />
            </div>
          )}
        </div>
      )}
    </Sheet>
  );
}
