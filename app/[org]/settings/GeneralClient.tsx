"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import OrgLogo from "@/components/OrgLogo";
import { ORG_LOGO } from "@/lib/org-logo";
import { slugify } from "@/lib/slug";
import { deleteOrg, removeMember, setOrgLogoUrl, updateOrg, uploadOrgLogo } from "./actions";

type Org = { id: string; name: string; slug: string; logoUrl: string | null };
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
        <LogoField org={org} canManage={canManage} />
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

/** Upload an image or paste a link; changes apply right away. */
function LogoField({ org, canManage }: { org: Org; canManage: boolean }) {
  const router = useRouter();
  const file = useRef<HTMLInputElement>(null);
  const [linking, setLinking] = useState(false);
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function apply(run: () => Promise<{ ok: true } | { ok: false; error: string }>) {
    setBusy(true);
    setErr(null);
    const r = await run();
    setBusy(false);
    if (!r.ok) return setErr(r.error);
    setLinking(false);
    setLink("");
    router.refresh();
  }

  function upload(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    const form = new FormData();
    form.set("file", f);
    apply(() => uploadOrgLogo(org.id, form));
  }

  return (
    <div className="field-group">
      <span className="field-label">Logo</span>
      <div className="logo-field">
        <OrgLogo name={org.name} url={org.logoUrl} size="lg" />
        {canManage && (linking ? (
          <div className="logo-acts" style={{ flex: 1 }}>
            <input className="inp" type="url" autoFocus placeholder="https://…/logo.png" value={link} style={{ flex: 1, minWidth: 200 }}
              onChange={(e) => setLink(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") { e.preventDefault(); if (link.trim()) apply(() => setOrgLogoUrl(org.id, link)); }
                if (e.key === "Escape") setLinking(false);
              }} />
            <button type="button" className="btn btn-primary" disabled={busy || !link.trim()} onClick={() => apply(() => setOrgLogoUrl(org.id, link))}>Save</button>
            <button type="button" className="btn" onClick={() => { setLinking(false); setErr(null); }}>Cancel</button>
          </div>
        ) : (
          <div className="logo-acts">
            <button type="button" className="btn" disabled={busy} onClick={() => file.current?.click()}>{busy ? "Saving…" : "Upload"}</button>
            <button type="button" className="btn" disabled={busy} onClick={() => setLinking(true)}>Use link</button>
            {org.logoUrl && <button type="button" className="btn btn-danger" disabled={busy} onClick={() => apply(() => setOrgLogoUrl(org.id, null))}>Remove</button>}
            <input ref={file} type="file" accept={ORG_LOGO.accept} hidden onChange={upload} />
          </div>
        ))}
      </div>
      {err && <span className="set-msg err">{err}</span>}
    </div>
  );
}
