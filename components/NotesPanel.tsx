"use client";

import { useCallback, useEffect, useState } from "react";
import { LocalTime } from "@/components/timezone";
import { PERMISSIONS } from "@/lib/permissions";
import { initials } from "@/lib/people";
import type { Note, NoteThread } from "@/lib/notes";
import { CheckIcon, ReplyIcon, TrashIcon, UndoIcon } from "./icons";
import { useCan } from "./workspace-context";

// Session notes as threads: each top-level note collects a flat list of
// replies (one level; you reply in the thread, never to a reply).

export type NoteViewer = { id: string; label: string };

type Api = (method: "GET" | "POST" | "PATCH" | "DELETE", body?: object) => Promise<boolean>;

export default function NotesPanel({ sessionId, initial, viewer }: { sessionId: string; initial: NoteThread[]; viewer: NoteViewer }) {
  const canWrite = useCan(PERMISSIONS.notesWrite);
  const canDeleteAny = useCan(PERMISSIONS.workspaceManage);
  const [threads, setThreads] = useState<NoteThread[]>(initial);
  const [error, setError] = useState<string | null>(null);
  const [showResolved, setShowResolved] = useState(false);

  /** Every change answers with the session's threads. */
  const api: Api = useCallback(async (method, body) => {
    setError(null);
    const res = await fetch(`/api/sessions/${sessionId}/annotations`, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      setError(data?.error ?? "Something went wrong. Try again.");
      return false;
    }
    setThreads(data.threads);
    return true;
  }, [sessionId]);

  // Pick up teammates' replies when coming back to the tab.
  useEffect(() => {
    const onFocus = () => { if (document.visibilityState === "visible") api("GET"); };
    document.addEventListener("visibilitychange", onFocus);
    return () => document.removeEventListener("visibilitychange", onFocus);
  }, [api]);

  const canDelete = (n: Note) => canWrite && (canDeleteAny || n.author.id === viewer.id);
  const open = threads.filter((t) => !t.resolved);
  const resolved = threads.filter((t) => t.resolved);

  return (
    <div className="notes-sidebar">
      <div className="notes-sidebar-h">
        <span className="notes-sidebar-title">
          Notes
          {open.length > 0 && <span className="badge gray">{open.length}</span>}
        </span>
        {resolved.length > 0 && (
          <button type="button" className="link-btn" onClick={() => setShowResolved((v) => !v)}>
            {showResolved ? "Hide" : "Show"} resolved ({resolved.length})
          </button>
        )}
      </div>

      <div className="notes-sidebar-list">
        {open.length === 0 && !showResolved && (
          <div className="empty notes-empty">
            {resolved.length ? "All threads are resolved." : canWrite ? "No notes yet. Start a thread below." : "No notes yet."}
          </div>
        )}
        {(showResolved ? threads : open).map((t) => (
          <Thread key={t.id} thread={t} api={api} canWrite={canWrite} canDelete={canDelete} />
        ))}
        {error && <p className="nt-err">{error}</p>}
      </div>

      {canWrite ? (
        <Composer
          className="notes-sidebar-compose"
          placeholder="Start a thread: observations, false positives, follow-ups…"
          footer={<span className="muted" style={{ fontSize: 12, marginLeft: 8 }}>Posting as {viewer.label}</span>}
          submitLabel="Add note"
          onSubmit={(note) => api("POST", { note })}
        />
      ) : (
        <p className="muted" style={{ fontSize: 12, padding: "10px 14px", margin: 0 }}>You have read-only access to this workspace.</p>
      )}
    </div>
  );
}

function Thread({ thread: t, api, canWrite, canDelete }: {
  thread: NoteThread;
  api: Api;
  canWrite: boolean;
  canDelete: (n: Note) => boolean;
}) {
  const [replying, setReplying] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const collapsed = !!t.resolved && !expanded;

  const remove = (n: Note, isThread: boolean) => {
    const what = isThread && t.replies.length ? `this thread and its ${t.replies.length} repl${t.replies.length === 1 ? "y" : "ies"}` : "this note";
    if (window.confirm(`Delete ${what}?`)) api("DELETE", { annotationId: n.id });
  };

  if (collapsed) {
    return (
      <div className="nt nt-resolved">
        <button type="button" className="nt-collapsed" onClick={() => setExpanded(true)}>
          <CheckIcon size={13} />
          <span className="nt-collapsed-t">{t.body}</span>
        </button>
        <div className="nt-resolved-by">
          Resolved by {t.resolved!.by}
          {t.replies.length > 0 && ` · ${t.replies.length} repl${t.replies.length === 1 ? "y" : "ies"}`}
        </div>
      </div>
    );
  }

  return (
    <div className={`nt${t.resolved ? " nt-resolved" : ""}`}>
      <NoteView
        note={t}
        actions={
          <>
            {canWrite && (t.resolved ? (
              <button type="button" className="nt-act" title="Reopen thread" aria-label="Reopen thread" onClick={() => api("PATCH", { threadId: t.id, resolved: false })}>
                <UndoIcon size={14} />
              </button>
            ) : (
              <button type="button" className="nt-act" title="Resolve thread" aria-label="Resolve thread" onClick={() => api("PATCH", { threadId: t.id, resolved: true })}>
                <CheckIcon size={14} />
              </button>
            ))}
            {canDelete(t) && (
              <button type="button" className="nt-act nt-act-del" title="Delete thread" aria-label="Delete thread" onClick={() => remove(t, true)}>
                <TrashIcon size={14} />
              </button>
            )}
          </>
        }
      />

      {t.replies.length > 0 && (
        <div className="nt-replies">
          {t.replies.map((r) => (
            <NoteView
              key={r.id}
              note={r}
              small
              actions={canDelete(r) && (
                <button type="button" className="nt-act nt-act-del" title="Delete reply" aria-label="Delete reply" onClick={() => remove(r, false)}>
                  <TrashIcon size={13} />
                </button>
              )}
            />
          ))}
        </div>
      )}

      {t.resolved && (
        <div className="nt-resolved-by">
          Resolved by {t.resolved.by} · <button type="button" className="link-btn" onClick={() => setExpanded(false)}>Collapse</button>
        </div>
      )}

      {canWrite && !t.resolved && (replying ? (
        <Composer
          className="nt-reply-box"
          autoFocus
          placeholder="Reply in thread…"
          submitLabel="Reply"
          onCancel={() => setReplying(false)}
          onSubmit={async (note) => {
            const ok = await api("POST", { note, threadId: t.id });
            if (ok) setReplying(false);
            return ok;
          }}
        />
      ) : (
        <button type="button" className="nt-reply" onClick={() => setReplying(true)}>
          <ReplyIcon size={13} /> Reply
        </button>
      ))}
    </div>
  );
}

function NoteView({ note: n, small = false, actions }: { note: Note; small?: boolean; actions?: React.ReactNode }) {
  return (
    <div className={`nt-note${small ? " nt-note-sm" : ""}`}>
      <div className="nt-meta">
        <span className="nt-av" aria-hidden>
          {n.author.avatarUrl ? <img src={n.author.avatarUrl} alt="" referrerPolicy="no-referrer" /> : initials({ name: n.author.name })}
        </span>
        <span className="note-author">{n.author.name}</span>
        <span className="muted" style={{ fontSize: 12 }}><LocalTime iso={n.createdAt} /></span>
        <span className="nt-acts">{actions}</span>
      </div>
      <div className="note-body">{n.body}</div>
    </div>
  );
}

function Composer({ className, placeholder, submitLabel, footer, autoFocus, onSubmit, onCancel }: {
  className: string;
  placeholder: string;
  submitLabel: string;
  footer?: React.ReactNode;
  autoFocus?: boolean;
  onSubmit: (note: string) => Promise<boolean>;
  onCancel?: () => void;
}) {
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  async function submit() {
    if (!note.trim() || saving) return;
    setSaving(true);
    const ok = await onSubmit(note);
    setSaving(false);
    if (ok) setNote("");
  }

  return (
    <form className={className} onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <div className="notes-compose-box">
        <textarea
          className="note-area"
          placeholder={placeholder}
          value={note}
          autoFocus={autoFocus}
          onChange={(e) => setNote(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); submit(); }
            if (e.key === "Escape" && onCancel) onCancel();
          }}
          rows={onCancel ? 2 : 3}
        />
        <div className="note-footer">
          {footer}
          <span className="grow" />
          {onCancel && <button type="button" className="btn" onClick={onCancel}>Cancel</button>}
          <button type="submit" className="btn btn-primary" disabled={saving || !note.trim()}>
            {saving ? "Saving…" : submitLabel}
          </button>
        </div>
      </div>
    </form>
  );
}
