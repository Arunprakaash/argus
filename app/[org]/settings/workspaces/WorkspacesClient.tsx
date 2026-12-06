"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import Sheet from "@/components/Sheet";
import { GridIcon, PencilIcon, PlusIcon } from "@/components/icons";
import { slugify } from "@/lib/slug";
import type { OrgWorkspace } from "@/lib/org-admin";
import { createWorkspace, deleteWorkspace, updateWorkspace } from "../actions";

type Row = OrgWorkspace & { path: string | null };
type Editing = { kind: "new" } | { kind: "edit"; ws: Row } | null;

const sessionsLabel = (n: number) => `${n.toLocaleString()} session${n === 1 ? "" : "s"}`;

export default function WorkspacesClient({ orgId, orgSlug, canManage, workspaces }: { orgId: string; orgSlug: string; canManage: boolean; workspaces: Row[] }) {
  const router = useRouter();
  const [editing, setEditing] = useState<Editing>(null);

  return (
    <>
      <div className="set-head">
        <h1 className="page">Workspaces</h1>
        {canManage && <button type="button" className="btn btn-primary" onClick={() => setEditing({ kind: "new" })}><PlusIcon size={14} /> New workspace</button>}
      </div>
      <div className="set-list">
        {workspaces.length === 0 && <div className="set-empty">No workspaces yet.</div>}
        {workspaces.map((w) => (
          <div key={w.id} className="set-row">
            <div className="set-who">
              <span className="av"><GridIcon size={13} /></span>
              <span>
                <b>{w.path ? <Link href={w.path}>{w.name}</Link> : w.name}</b>
                <small className="mono">/{orgSlug}/{w.slug}</small>
              </span>
            </div>
            <span className="set-meta">{sessionsLabel(w.sessions)}</span>
            {canManage && (
              <button type="button" className="icon-act" title="Edit" aria-label={`Edit ${w.name}`} onClick={() => setEditing({ kind: "edit", ws: w })}>
                <PencilIcon size={14} />
              </button>
            )}
          </div>
        ))}
      </div>
      {editing && (
        <WorkspaceSheet
          orgId={orgId}
          orgSlug={orgSlug}
          ws={editing.kind === "edit" ? editing.ws : null}
          onClose={() => setEditing(null)}
          onDone={(path) => { setEditing(null); if (path) router.push(path); else router.refresh(); }}
        />
      )}
    </>
  );
}

function WorkspaceSheet({ orgId, orgSlug, ws, onClose, onDone }: { orgId: string; orgSlug: string; ws: Row | null; onClose: () => void; onDone: (path?: string) => void }) {
  const [name, setName] = useState(ws?.name ?? "");
  const [slug, setSlug] = useState(ws?.slug ?? "");
  const [slugTouched, setSlugTouched] = useState(!!ws);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [confirm, setConfirm] = useState("");

  async function save() {
    setBusy(true);
    setError(null);
    if (ws) {
      const r = await updateWorkspace(orgId, ws.id, { name, slug });
      setBusy(false);
      if (!r.ok) return setError(r.error);
      return onDone();
    }
    const r = await createWorkspace(orgId, { name, slug });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    onDone(r.path);
  }

  async function destroy() {
    if (!ws) return;
    setBusy(true);
    const r = await deleteWorkspace(orgId, ws.id, confirm);
    setBusy(false);
    if (!r.ok) return setError(r.error);
    onDone();
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title={ws ? ws.name : "New workspace"}
      icon={<GridIcon size={18} />}
      footer={
        <>
          {error && <span className="set-msg err">{error}</span>}
          <span className="grow" />
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="button" className="btn btn-primary" onClick={save} disabled={busy || !name.trim() || !slug}>{busy ? "Saving…" : ws ? "Save" : "Create"}</button>
        </>
      }
    >
      <div className="field-group" style={{ gap: 18 }}>
        <label className="field-group">
          <span className="field-label">Name</span>
          <input className="inp" autoFocus value={name} maxLength={80} placeholder="Production"
            onChange={(e) => { setName(e.target.value); if (!slugTouched) setSlug(slugify(e.target.value)); }} />
        </label>
        <label className="field-group">
          <span className="field-label">URL</span>
          <div className="inp-group">
            <span>/{orgSlug}/</span>
            <input className="inp mono" value={slug} maxLength={40}
              onChange={(e) => { setSlugTouched(true); setSlug(e.target.value.toLowerCase()); }} />
          </div>
          {ws && slug !== ws.slug && <span className="field-hint">Old links will stop working.</span>}
        </label>
        {ws && (
          <div className="field-group" style={{ marginTop: 12 }}>
            <span className="field-label">Danger zone</span>
            <div className="set-list">
              <div className="danger-row">
                <span>Delete workspace and its {sessionsLabel(ws.sessions)}</span>
                <button type="button" className="btn btn-danger" onClick={() => setDeleting((d) => !d)}>Delete</button>
              </div>
              {deleting && (
                <div className="danger-confirm">
                  <input className="inp mono" autoFocus placeholder={`Type ${ws.slug}`} value={confirm} onChange={(e) => setConfirm(e.target.value)} />
                  <button type="button" className="btn btn-danger" disabled={busy || confirm !== ws.slug} onClick={destroy}>Delete forever</button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </Sheet>
  );
}
