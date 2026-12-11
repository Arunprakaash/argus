"use client";

import Link from "next/link";
import { useState } from "react";
import { PERMISSIONS } from "@/lib/permissions";
import { testCasesPath } from "@/lib/slug";
import { TEST_CASE_LIMITS } from "@/lib/test-case-shape";
import { Dialog } from "./Modal";
import { CheckIcon, FlaskIcon } from "./icons";
import { useCan, useWorkspace } from "./workspace-context";

/** The test case a session was saved as. */
export type SavedTestCase = { id: string };

/** "Save as test case" in a session's header; once saved, a link to the test case. */
export default function SaveTestCaseButton({ sessionId, defaultName, saved: initial }: {
  sessionId: string;
  defaultName: string;
  saved: SavedTestCase | null;
}) {
  const ws = useWorkspace();
  const canSave = useCan(PERMISSIONS.notesWrite);
  const [saved, setSaved] = useState(initial);
  const [open, setOpen] = useState(false);

  if (saved) {
    return (
      <Link className="btn" href={testCasesPath(ws.path, saved.id)} title="This session is saved as a test case">
        <CheckIcon size={15} /> Test case
      </Link>
    );
  }
  if (!canSave) return null;
  return (
    <>
      <button type="button" className="btn" onClick={() => setOpen(true)}>
        <FlaskIcon size={15} /> Save as test case
      </button>
      {open && (
        <SaveDialog
          sessionId={sessionId}
          defaultName={defaultName}
          onClose={() => setOpen(false)}
          onSaved={(id) => { setSaved({ id }); setOpen(false); }}
        />
      )}
    </>
  );
}

function SaveDialog({ sessionId, defaultName, onClose, onSaved }: {
  sessionId: string;
  defaultName: string;
  onClose: () => void;
  onSaved: (id: string) => void;
}) {
  const [name, setName] = useState(defaultName.slice(0, TEST_CASE_LIMITS.name));
  const [expected, setExpected] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    if (busy || !name.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/sessions/${sessionId}/test-case`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, expected }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) return setError(data?.error ?? "Couldn't save. Try again.");
      onSaved(data.id);
    } catch {
      setError("Couldn't reach Argus. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      onClose={onClose}
      title="Save as test case"
      icon={<FlaskIcon size={18} />}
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
          <input className="inp" autoFocus value={name} maxLength={TEST_CASE_LIMITS.name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="field-group">
          <span className="field-label">What should the agent do?</span>
          <textarea
            className="inp"
            rows={4}
            value={expected}
            maxLength={TEST_CASE_LIMITS.expected}
            placeholder="e.g. Ask all five questions even when the candidate interrupts."
            onChange={(e) => setExpected(e.target.value)}
          />
          <span className="field-hint">The transcript is kept with the test case, even after the session is deleted.</span>
        </label>
      </form>
    </Dialog>
  );
}
