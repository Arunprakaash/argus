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
  const [deleting, setDeleting] = useState(false);
  const [confirm, setConfirm] = useState("");
  const [dangerErr, setDangerErr] = useState<string | null>(null);

  const dirty = name.trim() !== org.name || slug !== org.slug;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    const r = await updateOrg(org.id, { name, slug });
    setBusy(false);
    if (!r.ok) return setMsg({ err: true, text: r.error });
    setMsg({ err: false, text: "Saved" });
    if (r.slug !== org.slug) router.replace(`/${r.slug}/settings`);
    else router.refresh();
  }

  async function leave() {
    if (!window.confirm(`Leave ${org.name}?`)) return;
    const r = await removeMember(org.id, viewerId);
    if (!r.ok) return setDangerErr(r.error);
    router.replace("/");
  }

  async function destroy() {
    const r = await deleteOrg(org.id, confirm);
    if (!r.ok) return setDangerErr(r.error);
    router.replace("/");
  }

  return (
    <>
      <form className="set-form set-sec" onSubmit={save}>
        <label className="field-group">
          <span className="field-label">Name</span>
          <input className="inp" value={name} disabled={!canManage} maxLength={80} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="field-group">
          <span className="field-label">URL</span>
          <div className="inp-group">
            <span>/</span>
            <input className="inp mono" value={slug} disabled={!canManage} maxLength={40}
              onChange={(e) => setSlug(slugify(e.target.value) || e.target.value.toLowerCase())} />
          </div>
          {slug !== org.slug && <span className="field-hint">Old links will stop working.</span>}
        </label>
        {canManage && (
          <div className="set-actions">
            <button type="submit" className="btn btn-primary" disabled={busy || !dirty}>{busy ? "Saving…" : "Save"}</button>
            {msg && <span className={`set-msg${msg.err ? " err" : ""}`}>{msg.text}</span>}
          </div>
        )}
      </form>

      <section className="set-sec">
        <h2 className="set-sec-h">Danger zone</h2>
        <div className="set-list">
          <div className="danger-row">
            <span>Leave organization</span>
            <button type="button" className="btn btn-danger" onClick={leave}>Leave</button>
          </div>
          {canDelete && (
            <>
              <div className="danger-row">
                <span>Delete organization</span>
                <button type="button" className="btn btn-danger" onClick={() => setDeleting((d) => !d)}>Delete</button>
              </div>
              {deleting && (
                <div className="danger-confirm">
                  <input className="inp mono" autoFocus placeholder={`Type ${org.slug}`} value={confirm} onChange={(e) => setConfirm(e.target.value)} />
                  <button type="button" className="btn btn-danger" disabled={confirm !== org.slug} onClick={destroy}>Delete forever</button>
                </div>
              )}
            </>
          )}
        </div>
        {dangerErr && <p className="set-msg err">{dangerErr}</p>}
      </section>
    </>
  );
}
