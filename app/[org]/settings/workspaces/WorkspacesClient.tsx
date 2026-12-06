"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import Sheet from "@/components/Sheet";
import { GridIcon, PlusIcon } from "@/components/icons";
import { slugify } from "@/lib/slug";
import type { OrgWorkspace } from "@/lib/org-admin";
import { createWorkspace, deleteWorkspace, updateWorkspace } from "../actions";

type Row = OrgWorkspace & { path: string | null };
type Editing = { kind: "new" } | { kind: "edit"; ws: Row } | null;

export default function WorkspacesClient({ orgId, orgSlug, canManage, workspaces }: { orgId: string; orgSlug: string; canManage: boolean; workspaces: Row[] }) {
  const router = useRouter();
  const [editing, setEditing] = useState<Editing>(null);

  return (
    <section className="set-sec">
      <div className="ig-sec-h">
        <h2>{workspaces.length} workspace{workspaces.length === 1 ? "" : "s"}</h2>
        {canManage && <button type="button" className="btn btn-primary" onClick={() => setEditing({ kind: "new" })}><PlusIcon size={14} /> New workspace</button>}
      </div>
      <div className="card">
        {workspaces.length === 0 && <div className="set-empty">No workspaces yet.</div>}
        {workspaces.map((w) => (
          <div key={w.id} className="set-row">
            <div className="set-who">
              <span className="set-av" aria-hidden><GridIcon size={14} /></span>
              <span>
                <b>{w.path ? <Link href={w.path}>{w.name}</Link> : w.name}</b>
                <small className="mono">/{orgSlug}/{w.slug} · {w.sessions.toLocaleString()} session{w.sessions === 1 ? "" : "s"}</small>
              </span>
            </div>
            {canManage && (
              <div className="set-ctl">
                <button type="button" className="btn" onClick={() => setEditing({ kind: "edit", ws: w })}>Edit</button>
              </div>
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
    </section>
  );
}

function WorkspaceSheet({ orgId, orgSlug, ws, onClose, onDone }: { orgId: string; orgSlug: string; ws: Row | null; onClose: () => void; onDone: (path?: string) => void }) {
  const [name, setName] = useState(ws?.name ?? "");
  const [slug, setSlug] = useState(ws?.slug ?? "");
  const [slugTouched, setSlugTouched] = useState(!!ws);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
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
      title={ws ? `Edit ${ws.name}` : "New workspace"}
      icon={<GridIcon size={18} />}
      footer={
        <>
          {error && <span className="set-msg err">{error}</span>}
          <span className="grow" />
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="button" className="btn btn-primary" onClick={save} disabled={busy || !name.trim() || !slug}>{busy ? "Saving…" : ws ? "Save" : "Create workspace"}</button>
        </>
      }
    >
      <div className="field-group" style={{ gap: 18 }}>
        <label className="field-group">
          <span className="field-label">Name</span>
          <input className="inp" autoFocus value={name} maxLength={80} placeholder="Sia production"
            onChange={(e) => { setName(e.target.value); if (!slugTouched) setSlug(slugify(e.target.value)); }} />
        </label>
        <label className="field-group">
          <span className="field-label">URL</span>
          <input className="inp mono" value={slug} maxLength={40}
            onChange={(e) => { setSlugTouched(true); setSlug(e.target.value.toLowerCase()); }} />
          <span className="field-hint">/{orgSlug}/<b>{slug || "…"}</b>{ws && " · Changing it breaks old links."}</span>
        </label>
        {ws && (
          <div className="card set-danger">
            <div className="card-h">Delete workspace</div>
            <div className="card-b field-group">
              <span className="muted" style={{ fontSize: 13 }}>
                Deletes its {ws.sessions.toLocaleString()} session{ws.sessions === 1 ? "" : "s"}, notes, settings and API keys. It can&apos;t be undone.
              </span>
              <div className="row">
                <input className="inp mono" style={{ maxWidth: 220 }} placeholder={`Type ${ws.slug}`} value={confirm} onChange={(e) => setConfirm(e.target.value)} />
                <button type="button" className="btn btn-danger" disabled={busy || confirm !== ws.slug} onClick={destroy}>Delete</button>
              </div>
            </div>
          </div>
        )}
      </div>
    </Sheet>
  );
}
