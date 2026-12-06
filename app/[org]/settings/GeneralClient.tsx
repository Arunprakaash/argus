"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { slugify } from "@/lib/slug";
import { deleteOrg, removeMember, updateOrg } from "./actions";

type Org = { id: string; name: string; slug: string };
type Msg = { err: boolean; text: string } | null;

export default function GeneralClient({ org, viewerId, canManage, canDelete }: { org: Org; viewerId: string; canManage: boolean; canDelete: boolean }) {
  const router = useRouter();
  const [name, setName] = useState(org.name);
  const [slug, setSlug] = useState(org.slug);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const [confirm, setConfirm] = useState("");
  const [dangerMsg, setDangerMsg] = useState<Msg>(null);

  const dirty = name.trim() !== org.name || slug !== org.slug;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    const r = await updateOrg(org.id, { name, slug });
    setBusy(false);
    if (!r.ok) return setMsg({ err: true, text: r.error });
    setMsg({ err: false, text: "Saved." });
    if (r.slug !== org.slug) router.replace(`/${r.slug}/settings`);
    else router.refresh();
  }

  async function leave() {
    if (!window.confirm(`Leave ${org.name}? You'll lose access to its workspaces.`)) return;
    const r = await removeMember(org.id, viewerId);
    if (!r.ok) return setDangerMsg({ err: true, text: r.error });
    router.replace("/");
  }

  async function destroy() {
    const r = await deleteOrg(org.id, confirm);
    if (!r.ok) return setDangerMsg({ err: true, text: r.error });
    router.replace("/");
  }

  return (
    <>
      <section className="set-sec">
        <h2>Details</h2>
        <p>The name people see and the first part of every Argus URL for this organization.</p>
        <form className="set-form" onSubmit={save}>
          <label className="field-group">
            <span className="field-label">Name</span>
            <input className="inp" value={name} disabled={!canManage} maxLength={80} onChange={(e) => setName(e.target.value)} />
          </label>
          <label className="field-group">
            <span className="field-label">URL</span>
            <input className="inp mono" value={slug} disabled={!canManage} maxLength={40}
              onChange={(e) => setSlug(slugify(e.target.value) || e.target.value.toLowerCase())} />
            <span className="field-hint">argus/<b>{slug || "…"}</b>/… · Changing it breaks old links.</span>
          </label>
          {canManage && (
            <div className="set-actions">
              <button type="submit" className="btn btn-primary" disabled={busy || !dirty}>{busy ? "Saving…" : "Save"}</button>
              {msg && <span className={`set-msg${msg.err ? " err" : ""}`}>{msg.text}</span>}
            </div>
          )}
        </form>
      </section>

      <section className="set-sec">
        <div className="card set-danger">
          <div className="card-h">Leave or delete</div>
          <div className="card-b" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            <div className="row" style={{ justifyContent: "space-between" }}>
              <span className="muted" style={{ fontSize: 13 }}>Remove yourself from {org.name}. An owner can invite you back.</span>
              <button type="button" className="btn btn-danger" onClick={leave}>Leave organization</button>
            </div>
            {canDelete && (
              <div className="field-group">
                <span className="muted" style={{ fontSize: 13 }}>
                  Deleting removes every workspace, session, recording link, note, setting and API key in {org.name}. It can&apos;t be undone.
                </span>
                <div className="row">
                  <input className="inp mono" style={{ maxWidth: 260 }} placeholder={`Type ${org.slug} to confirm`} value={confirm} onChange={(e) => setConfirm(e.target.value)} />
                  <button type="button" className="btn btn-danger" disabled={confirm !== org.slug} onClick={destroy}>Delete organization</button>
                </div>
              </div>
            )}
            {dangerMsg && <span className={`set-msg${dangerMsg.err ? " err" : ""}`}>{dangerMsg.text}</span>}
          </div>
        </div>
      </section>
    </>
  );
}
