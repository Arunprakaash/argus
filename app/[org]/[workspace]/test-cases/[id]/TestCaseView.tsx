"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { useSetBreadcrumbTail } from "@/components/breadcrumb-context";
import { LocalTime } from "@/components/timezone";
import TranscriptTurn from "@/components/TranscriptTurn";
import { useWorkspace } from "@/components/workspace-context";
import { fmtDuration } from "@/lib/format";
import { testCasesPath } from "@/lib/slug";
import type { TestCase } from "@/lib/test-case-shape";
import type { TurnRow } from "@/lib/transcript-timeline";

/** One test case: what the agent should do, where it came from, and the call as saved. */
export default function TestCaseView({ testCase: tc, savedBy, canDelete }: {
  testCase: TestCase;
  savedBy: string | null;
  canDelete: boolean;
}) {
  const ws = useWorkspace();
  useSetBreadcrumbTail(tc.name);
  const snap = tc.snapshot;

  // Snapshot turns carry seconds from the call's start; give them timestamps on
  // that clock so they render as ordinary transcript turns.
  const startMs = snap.startedAt ? new Date(snap.startedAt).getTime() : 0;
  const turns: TurnRow[] = useMemo(
    () => snap.turns.map((t, i) => ({
      id: String(i), role: t.role, text: t.text, interrupted: t.interrupted,
      ts: new Date(startMs + t.atSec * 1000).toISOString(),
    })),
    [snap.turns, startMs],
  );

  return (
    <div className="content">
      <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
        <div>
          <h1 className="page" style={{ marginBottom: 2 }}>{tc.name}</h1>
          <p className="sub" style={{ marginBottom: 0 }}>
            Saved{savedBy && <> by {savedBy}</>} <LocalTime iso={tc.createdAt} />
            {" · "}
            {tc.sessionId
              ? <Link href={`${ws.path}/sessions/${tc.sessionId}`}>Open the session</Link>
              : "The session has since been deleted"}
          </p>
        </div>
        {canDelete && <DeleteButton id={tc.id} />}
      </div>

      <section className="tc-section">
        <h2 className="tc-h">What the agent should do</h2>
        {tc.expected ? <p className="tc-expected-full">{tc.expected}</p> : <p className="muted">Not written down.</p>}
      </section>

      <section className="tc-section">
        <h2 className="tc-h">
          The call
          <span className="tc-meta">
            {snap.candidate && <>{snap.candidate} · </>}
            {snap.startedAt && <><LocalTime iso={snap.startedAt} /> · </>}
            {fmtDuration(snap.durationSec)} · {snap.turns.length} turns
          </span>
        </h2>
        {turns.length === 0
          ? <div className="empty">No transcript was saved.</div>
          : <div className="transcript tc-transcript">{turns.map((t) => <TranscriptTurn key={t.id} turn={t} startMs={startMs} />)}</div>}
      </section>
    </div>
  );
}

function DeleteButton({ id }: { id: string }) {
  const ws = useWorkspace();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    if (!window.confirm("Delete this test case? Its saved transcript goes with it.")) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/workspaces/${ws.id}/test-cases`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      if (!res.ok) return setError((await res.json().catch(() => null))?.error ?? "Couldn't delete. Try again.");
      router.push(testCasesPath(ws.path));
      router.refresh();
    } catch {
      setError("Couldn't reach Argus. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="row" style={{ gap: 8 }}>
      {error && <span className="set-msg err">{error}</span>}
      <button type="button" className="btn btn-danger" onClick={remove} disabled={busy}>{busy ? "Deleting…" : "Delete"}</button>
    </div>
  );
}
