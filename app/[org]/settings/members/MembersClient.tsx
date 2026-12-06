"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Avatar from "@/components/Avatar";
import Select, { type SelectOption } from "@/components/Select";
import { Dialog, Sheet } from "@/components/Modal";
import EmailInput from "@/components/EmailInput";
import { MAX_INVITE_EMAILS, isEmail, splitEmails } from "@/lib/email";
import { CopyIcon, GridIcon, MailIcon, PlusIcon, RefreshIcon, TrashIcon, XIcon } from "@/components/icons";
import { displayName } from "@/lib/people";
import { ORG_ROLES, ROLE_INFO, WORKSPACE_ROLES, WORKSPACE_ROLE_INFO, type OrgRole, type WorkspaceRole } from "@/lib/permissions";
import type { OrgMember, PendingInvitation } from "@/lib/org-admin";
import {
  inviteMembers, removeMember, resendInvitation, revokeInvitation, setOrgRole, setWorkspaceRole,
  type InviteOutcome,
} from "../actions";

type Ws = { id: string; name: string };
type Grants = Record<string, WorkspaceRole>;
type Result = { ok: true } | { ok: false; error: string };

const seesEverything = (role: OrgRole) => role === "owner" || role === "admin";

/** "Sia · Reviewer", "3 workspaces", "No workspaces". */
function accessLabel(grants: Grants, workspaces: Ws[]): string {
  const ids = Object.keys(grants);
  if (!ids.length) return "No workspaces";
  if (ids.length > 1) return `${ids.length} workspaces`;
  const ws = workspaces.find((w) => w.id === ids[0]);
  return `${ws?.name ?? "1 workspace"} · ${WORKSPACE_ROLE_INFO[grants[ids[0]]].title}`;
}

function expiresLabel(iso: string): string {
  const days = Math.ceil((new Date(iso).getTime() - Date.now()) / 86_400_000);
  return days <= 0 ? "Expired" : days === 1 ? "Expires tomorrow" : `Expires in ${days} days`;
}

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
  const [editing, setEditing] = useState<OrgMember | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [link, setLink] = useState<{ email: string; url: string; sent: boolean } | null>(null);

  async function run(p: Promise<Result>) {
    setError(null);
    const r = await p;
    if (!r.ok) return setError(r.error);
    router.refresh();
  }

  const roleOptions = (current: OrgRole) => ORG_ROLES.filter((r) => canOwners || (r !== "owner" && current !== "owner") || r === current);

  return (
    <>
      <div className="set-head">
        <h1 className="page">Members</h1>
        {canMembers && <button type="button" className="btn btn-primary" onClick={() => setInviting(true)}><PlusIcon size={14} /> Invite</button>}
      </div>
      {error && <p className="set-msg err" style={{ margin: "0 0 12px" }}>{error}</p>}

      <section className="set-sec">
        <div className="set-list">
          {members.map((m) => {
            const you = m.id === viewerId;
            const locked = !canMembers || (m.role === "owner" && !canOwners);
            return (
              <div key={m.id} className="set-row">
                <div className="set-who">
                  <Avatar name={m.name} email={m.email} url={m.avatarUrl} />
                  <span>
                    <b>{displayName(m)}{you && <span className="set-you"> · you</span>}</b>
                    <small>{m.email}</small>
                  </span>
                </div>
                <div className="set-ctl">
                  {seesEverything(m.role) ? (
                    <span className="set-chip static"><GridIcon size={12} /> All workspaces</span>
                  ) : (
                    <button type="button" className={`set-chip${canMembers ? "" : " static"}`} disabled={!canMembers} onClick={() => setEditing(m)}>
                      <GridIcon size={12} /> {accessLabel(m.grants, workspaces)}
                    </button>
                  )}
                  {locked ? (
                    <span className="set-meta" style={{ minWidth: 84, textAlign: "right" }}>{ROLE_INFO[m.role].title}</span>
                  ) : (
                    <Select label={`Role of ${displayName(m)}`} value={m.role}
                      options={roleOptions(m.role).map((r) => ({ value: r, label: ROLE_INFO[r].title }))}
                      onChange={(r) => run(setOrgRole(orgId, m.id, r))} />
                  )}
                  {canMembers && (
                    <button type="button" className="icon-act danger" title="Remove" aria-label={`Remove ${displayName(m)}`}
                      style={{ visibility: you || locked ? "hidden" : undefined }}
                      onClick={() => { if (window.confirm(`Remove ${displayName(m)}?`)) run(removeMember(orgId, m.id)); }}>
                      <TrashIcon size={14} />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {canMembers && invitations.length > 0 && (
        <section className="set-sec">
          <h2 className="set-sec-h">Invitations</h2>
          {link && (
            <div style={{ marginBottom: 10 }}>
              <CopyLink url={link.url} note={link.sent ? `Sent to ${link.email}` : null} />
            </div>
          )}
          <div className="set-list">
            {invitations.map((i) => (
              <div key={i.id} className="set-row">
                <div className="set-who">
                  <span className="av"><MailIcon size={13} /></span>
                  <span>
                    <b style={{ fontWeight: 500 }}>{i.email}</b>
                    <small>{ROLE_INFO[i.role].title} · {expiresLabel(i.expiresAt)}</small>
                  </span>
                </div>
                <div className="set-ctl">
                  <button type="button" className="icon-act" title={i.expired ? "Renew" : "Resend"} aria-label={`Resend to ${i.email}`} onClick={async () => {
                    setError(null);
                    const r = await resendInvitation(orgId, i.id);
                    if (!r.ok) return setError(r.error);
                    setLink({ email: i.email, url: r.link, sent: r.sent });
                    router.refresh();
                  }}><RefreshIcon size={14} /></button>
                  <button type="button" className="icon-act danger" title="Revoke" aria-label={`Revoke ${i.email}`} onClick={() => run(revokeInvitation(orgId, i.id))}>
                    <XIcon size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {editing && (
        <AccessSheet
          member={editing}
          workspaces={workspaces}
          onClose={() => setEditing(null)}
          onChange={(wsId, role) => run(setWorkspaceRole(orgId, editing.id, wsId, role)).then(() =>
            setEditing((m) => {
              if (!m) return m;
              const grants = { ...m.grants };
              if (role) grants[wsId] = role; else delete grants[wsId];
              return { ...m, grants };
            }),
          )}
        />
      )}
      {inviting && (
        <InviteDialog orgId={orgId} canOwners={canOwners} workspaces={workspaces} onClose={() => { setInviting(false); router.refresh(); }} />
      )}
    </>
  );
}

const GRANT_OPTIONS: SelectOption<WorkspaceRole | "">[] = [
  { value: "", label: "No access" },
  ...WORKSPACE_ROLES.map((r) => ({ value: r, label: WORKSPACE_ROLE_INFO[r].title })),
];

function GrantList({ workspaces, grants, onChange }: { workspaces: Ws[]; grants: Grants; onChange: (workspaceId: string, role: WorkspaceRole | null) => void }) {
  return (
    <div className="set-grants">
      {workspaces.map((w) => (
        <div key={w.id} className="set-grant">
          <span className={grants[w.id] ? "" : "muted"}>{w.name}</span>
          <Select label={`Access to ${w.name}`} value={grants[w.id] ?? ""} options={GRANT_OPTIONS}
            onChange={(r) => onChange(w.id, r || null)} />
        </div>
      ))}
    </div>
  );
}

function AccessSheet({ member, workspaces, onClose, onChange }: { member: OrgMember; workspaces: Ws[]; onClose: () => void; onChange: (wsId: string, role: WorkspaceRole | null) => void }) {
  return (
    <Sheet onClose={onClose} title={displayName(member)} icon={<GridIcon size={18} />}
      footer={<><span className="grow" /><button type="button" className="btn btn-primary" onClick={onClose}>Done</button></>}>
      <div className="field-group">
        <span className="field-label">Workspace access</span>
        <GrantList workspaces={workspaces} grants={member.grants} onChange={onChange} />
      </div>
    </Sheet>
  );
}

function CopyLink({ url, note }: { url: string; note?: string | null }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="field-group">
      <div className="ig-key">
        <code>{url}</code>
        <button type="button" className="btn" onClick={async () => { await navigator.clipboard.writeText(url); setCopied(true); }}>
          <CopyIcon size={14} /> {copied ? "Copied" : "Copy"}
        </button>
      </div>
      {note && <span className="field-hint">{note}</span>}
    </div>
  );
}

const OUTCOME: Record<InviteOutcome["status"], string> = {
  sent: "Sent",
  link: "Copy the link and send it",
  member: "Already a member",
  invalid: "Not a valid email",
};

function InviteDialog({ orgId, canOwners, workspaces, onClose }: { orgId: string; canOwners: boolean; workspaces: Ws[]; onClose: () => void }) {
  const [emails, setEmails] = useState<string[]>([]);
  const [role, setRole] = useState<OrgRole>("member");
  const [grants, setGrants] = useState<Grants>(() => (workspaces.length === 1 ? { [workspaces[0].id]: "reviewer" } : {}));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<InviteOutcome[] | null>(null);
  const [draft, setDraft] = useState("");
  // What Send sends: the chips plus anything still being typed.
  const typed = splitEmails(draft);
  const pending = [...new Set([...emails, ...typed])];
  const invalid = emails.filter((e) => !isEmail(e)).length; // flagged chips; half-typed text isn't an error yet
  const canSend = pending.length > 0 && !invalid && typed.every(isEmail) && !busy;

  async function send() {
    if (!canSend) return;
    setBusy(true);
    setError(null);
    const r = await inviteMembers(orgId, { emails: pending, role, grants: Object.entries(grants).map(([workspaceId, role]) => ({ workspaceId, role })) });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setResults(r.results);
  }

  const roles = [...ORG_ROLES].reverse().filter((r) => canOwners || r !== "owner");

  return (
    <Dialog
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
              <button type="button" className="btn btn-primary" onClick={send} disabled={!canSend}>{busy ? "Sending…" : pending.length > 1 ? `Send ${pending.length} invites` : "Send invite"}</button>
            </>
          )}
        </>
      }
    >
      {results ? (
        <div className="field-group" style={{ gap: 16 }}>
          {results.map((r) => (
            <div key={r.email} className="field-group">
              <div className="row" style={{ justifyContent: "space-between" }}>
                <b style={{ fontSize: 13 }}>{r.email}</b>
                <span className="set-meta">{OUTCOME[r.status]}</span>
              </div>
              {r.status === "link" && r.link && <CopyLink url={r.link} />}
            </div>
          ))}
        </div>
      ) : (
        <div className="field-group" style={{ gap: 20 }}>
          <div className="field-group">
            <span className="field-label">Email addresses</span>
            <EmailInput label="Email addresses" value={emails} onChange={setEmails} draft={draft} onDraftChange={setDraft} onSubmit={send} max={MAX_INVITE_EMAILS} autoFocus />
            <span className={invalid ? "field-hint err" : "field-hint"}>
              {invalid ? `Remove ${invalid === 1 ? "the address" : `the ${invalid} addresses`} in red to send.` : "Press Enter or comma after each address, or paste a list."}
            </span>
          </div>
          <div className="field-group">
            <span className="field-label">Role</span>
            <div className="seg seg-text" role="radiogroup" aria-label="Role">
              {roles.map((r) => (
                <button key={r} type="button" role="radio" aria-checked={role === r} className={role === r ? "on" : ""} onClick={() => setRole(r)}>
                  {ROLE_INFO[r].title}
                </button>
              ))}
            </div>
            <span className="field-hint">{ROLE_INFO[role].info}</span>
          </div>
          {role === "member" && workspaces.length > 0 && (
            <div className="field-group">
              <span className="field-label">Workspaces</span>
              <GrantList workspaces={workspaces} grants={grants} onChange={(id, r) => setGrants((g) => {
                const next = { ...g };
                if (r) next[id] = r; else delete next[id];
                return next;
              })} />
            </div>
          )}
        </div>
      )}
    </Dialog>
  );
}
