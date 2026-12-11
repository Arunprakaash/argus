"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { PERMISSIONS } from "@/lib/permissions";
import { VIEW_LIMITS, viewQuery } from "@/lib/saved-views-shape";
import { Dialog } from "./Modal";
import Switch from "./Switch";
import { BookmarkIcon } from "./icons";
import { useCan, useWorkspace } from "./workspace-context";

/** "Save view" on the Sessions list, while a filter is on: names the filter and pins it to the sidebar. */
export default function SaveViewButton() {
  const query = viewQuery(useSearchParams());
  const [open, setOpen] = useState(false);
  if (!query) return null;
  return (
    <>
      <button type="button" className="btn" onClick={() => setOpen(true)}>
        <BookmarkIcon size={15} /> Save view
      </button>
      {open && <SaveViewDialog query={query} onClose={() => setOpen(false)} />}
    </>
  );
}

function SaveViewDialog({ query, onClose }: { query: string; onClose: () => void }) {
  const ws = useWorkspace();
  const canShare = useCan(PERMISSIONS.notesWrite);
  const router = useRouter();
  const [name, setName] = useState("");
  const [shared, setShared] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    if (busy || !name.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/workspaces/${ws.id}/views`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, query, shared }),
      });
      if (!res.ok) return setError((await res.json().catch(() => null))?.error ?? "Couldn't save. Try again.");
      router.refresh();
      onClose();
    } catch {
      setError("Couldn't reach Argus. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      onClose={onClose}
      title="Save view"
      icon={<BookmarkIcon size={18} />}
      footer={
        <>
          {error && <span className="set-msg err">{error}</span>}
          <span className="grow" />
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="button" className="btn btn-primary" onClick={save} disabled={busy || !name.trim()}>{busy ? "Saving…" : "Save"}</button>
        </>
      }
    >
      <form className="field-group" style={{ gap: 18 }} onSubmit={(e) => { e.preventDefault(); save(); }}>
        <label className="field-group">
          <span className="field-label">Name</span>
          <input className="inp" autoFocus value={name} maxLength={VIEW_LIMITS.name} placeholder="Abandoned this week" onChange={(e) => setName(e.target.value)} />
          <span className="field-hint">Saves the current search, status and dates. It appears under Views in the sidebar.</span>
        </label>
        {canShare && (
          <div className="row" style={{ justifyContent: "space-between", gap: 12 }}>
            <span>
              <span className="field-label">Share with the workspace</span>
              <span className="field-hint" style={{ display: "block" }}>Everyone who can open {ws.name} sees it.</span>
            </span>
            <Switch checked={shared} onChange={setShared} label="Share with the workspace" />
          </div>
        )}
      </form>
    </Dialog>
  );
}
