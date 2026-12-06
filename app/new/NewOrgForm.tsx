"use client";

import { useState } from "react";
import { slugify } from "@/lib/slug";
import { createOrganization } from "./actions";

export default function NewOrgForm() {
  const [orgName, setOrgName] = useState("");
  const [orgSlug, setOrgSlug] = useState("");
  const [wsName, setWsName] = useState("Production");
  const [wsSlug, setWsSlug] = useState("production");
  const [touched, setTouched] = useState({ org: false, ws: false });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const r = await createOrganization({ orgName, orgSlug, wsName, wsSlug });
    if (!r.ok) {
      setBusy(false);
      return setError(r.error);
    }
    // Full load so the server layout picks up the new membership.
    window.location.href = r.path;
  }

  return (
    <form className="set-form" onSubmit={submit}>
      <label className="field-group">
        <span className="field-label">Organization</span>
        <input className="inp" required autoFocus maxLength={80} placeholder="Acme Inc." value={orgName}
          onChange={(e) => { setOrgName(e.target.value); if (!touched.org) setOrgSlug(slugify(e.target.value)); }} />
        <div className="inp-group">
          <span>/</span>
          <input className="inp mono" required maxLength={40} aria-label="Organization URL" value={orgSlug}
            onChange={(e) => { setTouched((t) => ({ ...t, org: true })); setOrgSlug(e.target.value.toLowerCase()); }} />
        </div>
      </label>
      <label className="field-group">
        <span className="field-label">Workspace</span>
        <input className="inp" required maxLength={80} value={wsName}
          onChange={(e) => { setWsName(e.target.value); if (!touched.ws) setWsSlug(slugify(e.target.value)); }} />
        <div className="inp-group">
          <span>/{orgSlug || "…"}/</span>
          <input className="inp mono" required maxLength={40} aria-label="Workspace URL" value={wsSlug}
            onChange={(e) => { setTouched((t) => ({ ...t, ws: true })); setWsSlug(e.target.value.toLowerCase()); }} />
        </div>
      </label>
      <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? "Creating…" : "Create"}</button>
      {error && <span className="set-msg err">{error}</span>}
    </form>
  );
}
