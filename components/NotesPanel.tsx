"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { LocalTime } from "@/components/timezone";
import { PERMISSIONS } from "@/lib/permissions";
import { matchPeople, mentionParts, mentionQuery, toMentionTokens, type Mentionable } from "@/lib/mentions";
import { noteText, type Note, type NoteThread } from "@/lib/notes";
import Avatar from "./Avatar";
import { CheckIcon, ReplyIcon, TrashIcon, UndoIcon } from "./icons";
import { useCan } from "./workspace-context";

// Session notes as threads: each top-level note collects a flat list of
// replies (one level; you reply in the thread, never to a reply). Type @ to
// mention someone who can open this workspace; the inbox links back here
// with ?note=<id>, which scrolls to the note and highlights it.

export type NoteViewer = { id: string; label: string };

/** Who can be mentioned, who's reading, and which note the URL points at. */
const Ctx = createContext<{ people: Mentionable[]; viewerId: string; focusId: string | null }>({ people: [], viewerId: "", focusId: null });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

type Api = (method: "GET" | "POST" | "PATCH" | "DELETE", body?: object) => Promise<boolean>;

export default function NotesPanel({ sessionId, initial, viewer, people }: { sessionId: string; initial: NoteThread[]; viewer: NoteViewer; people: Mentionable[] }) {
  const canWrite = useCan(PERMISSIONS.notesWrite);
  const canDeleteAny = useCan(PERMISSIONS.workspaceManage);
  const [threads, setThreads] = useState<NoteThread[]>(initial);
  const [error, setError] = useState<string | null>(null);
  const [showResolved, setShowResolved] = useState(false);
  const noteParam = useSearchParams().get("note");
  const focusId = noteParam && UUID.test(noteParam) ? noteParam : null;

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

  // Bring the linked note (?note=<id>, from the inbox or an email) into view,
  // once per link (not again on every refresh of the threads).
  const shown = useRef<string | null>(null);
  useEffect(() => {
    if (!focusId || shown.current === focusId) return;
    const thread = threads.find((t) => t.id === focusId || t.replies.some((r) => r.id === focusId));
    if (!thread) return;
    shown.current = focusId;
    if (thread.resolved) setShowResolved(true);
    const el = () => document.getElementById(`note-${focusId}`);
    requestAnimationFrame(() => el()?.scrollIntoView({ block: "center", behavior: "smooth" }));
  }, [focusId, threads]);

  const canDelete = (n: Note) => canWrite && (canDeleteAny || n.author.id === viewer.id);
  const open = threads.filter((t) => !t.resolved);
  const resolved = threads.filter((t) => t.resolved);

  return (
    <Ctx.Provider value={{ people, viewerId: viewer.id, focusId }}>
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
            {resolved.length ? "All resolved." : "No notes yet."}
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
          placeholder="Add a note, @ to mention"
          submitLabel="Add note"
          onSubmit={(note) => api("POST", { note })}
        />
      ) : (
        <p className="muted" style={{ fontSize: 12, padding: "10px 14px", margin: 0 }}>Read-only</p>
      )}
    </div>
    </Ctx.Provider>
  );
}

function Thread({ thread: t, api, canWrite, canDelete }: {
  thread: NoteThread;
  api: Api;
  canWrite: boolean;
  canDelete: (n: Note) => boolean;
}) {
  const { focusId } = useContext(Ctx);
  const [replying, setReplying] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const focused = focusId === t.id || t.replies.some((r) => r.id === focusId);
  useEffect(() => { if (focused) setExpanded(true); }, [focused]);
  const collapsed = !!t.resolved && !expanded && !focused;

  const remove = (n: Note, isThread: boolean) => {
    const what = isThread && t.replies.length ? `this thread and its ${t.replies.length} repl${t.replies.length === 1 ? "y" : "ies"}` : "this note";
    if (window.confirm(`Delete ${what}?`)) api("DELETE", { annotationId: n.id });
  };

  if (collapsed) {
    return (
      <div className="nt nt-resolved">
        <button type="button" className="nt-collapsed" onClick={() => setExpanded(true)}>
          <CheckIcon size={13} />
          <span className="nt-collapsed-t">{noteText(t)}</span>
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
          placeholder="Reply…"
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
  const { focusId, viewerId } = useContext(Ctx);
  return (
    <div id={`note-${n.id}`} className={`nt-note${small ? " nt-note-sm" : ""}${focusId === n.id ? " nt-focus" : ""}`}>
      <div className="nt-meta">
        <Avatar name={n.author.name} url={n.author.avatarUrl} size={small ? "xs" : "sm"} />
        <span className="note-author">{n.author.name}</span>
        <span className="muted" style={{ fontSize: 12 }}><LocalTime iso={n.createdAt} /></span>
        <span className="nt-acts">{actions}</span>
      </div>
      <div className="note-body">
        {mentionParts(n.body).map((part, i) => typeof part === "string" ? part : (
          <span key={i} className={`mention${part.id === viewerId ? " me" : ""}`}>@{n.mentions[part.id] ?? "someone"}</span>
        ))}
      </div>
    </div>
  );
}

function Composer({ className, placeholder, submitLabel, autoFocus, onSubmit, onCancel }: {
  className: string;
  placeholder: string;
  submitLabel: string;
  autoFocus?: boolean;
  onSubmit: (note: string) => Promise<boolean>;
  onCancel?: () => void;
}) {
  const { people } = useContext(Ctx);
  const area = useRef<HTMLTextAreaElement>(null);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  // People picked from the @ list; "@Name" becomes a mention token on send.
  const [picked, setPicked] = useState<Mentionable[]>([]);
  const [query, setQuery] = useState<{ start: number; query: string } | null>(null);
  const [active, setActive] = useState(0);
  const [pos, setPos] = useState<React.CSSProperties>({});
  const matches = query ? matchPeople(people, query.query) : [];
  const listOpen = matches.length > 0;

  /** Re-read the "@query" before the caret; place the list above the box. */
  function track(el: HTMLTextAreaElement) {
    const q = mentionQuery(el.value, el.selectionStart);
    setQuery(q);
    setActive(0);
    if (q) {
      const r = el.getBoundingClientRect();
      setPos({ left: r.left, width: r.width, bottom: window.innerHeight - r.top + 4 });
    }
  }

  function pick(p: Mentionable) {
    const el = area.current;
    if (!el || !query) return;
    const caret = el.selectionStart;
    const insert = `@${p.name} `;
    const next = note.slice(0, query.start) + insert + note.slice(caret);
    setNote(next);
    setPicked((list) => (list.some((x) => x.id === p.id) ? list : [...list, p]));
    setQuery(null);
    const at = query.start + insert.length;
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(at, at); });
  }

  async function submit() {
    if (!note.trim() || saving) return;
    setSaving(true);
    const ok = await onSubmit(toMentionTokens(note, picked));
    setSaving(false);
    if (ok) { setNote(""); setPicked([]); }
  }

  return (
    <form className={className} onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <div className="notes-compose-box">
        <textarea
          ref={area}
          className="note-area"
          placeholder={placeholder}
          value={note}
          autoFocus={autoFocus}
          onChange={(e) => { setNote(e.target.value); track(e.target); }}
          onSelect={(e) => track(e.currentTarget)}
          onBlur={() => setQuery(null)}
          onKeyDown={(e) => {
            if (listOpen) {
              if (e.key === "ArrowDown") { e.preventDefault(); setActive((i) => (i + 1) % matches.length); return; }
              if (e.key === "ArrowUp") { e.preventDefault(); setActive((i) => (i - 1 + matches.length) % matches.length); return; }
              if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); pick(matches[active]); return; }
              if (e.key === "Escape") { e.preventDefault(); setQuery(null); return; }
            }
            // Enter sends; Shift+Enter is a new line. Not while an IME is composing text.
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); }
            if (e.key === "Escape" && onCancel) onCancel();
          }}
          rows={onCancel ? 2 : 3}
          aria-autocomplete="list"
          aria-expanded={listOpen}
        />
        {listOpen && (
          <div className="pop mention-list" role="listbox" aria-label="Mention someone" style={pos}>
            {matches.map((p, i) => (
              <div
                key={p.id}
                role="option"
                aria-selected={i === active}
                className={`pop-item${i === active ? " active" : ""}`}
                onMouseEnter={() => setActive(i)}
                onMouseDown={(e) => { e.preventDefault(); pick(p); }}
              >
                <Avatar name={p.name} email={p.email} url={p.avatarUrl} size="xs" />
                <span className="grow">{p.name}</span>
                <span className="mention-email">{p.email}</span>
              </div>
            ))}
          </div>
        )}
        <div className="note-footer">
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
