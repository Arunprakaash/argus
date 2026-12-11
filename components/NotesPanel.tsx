"use client";

import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useTimeZone } from "@/components/timezone";
import { fmtAgo, fmtDate, fmtTimecode } from "@/lib/format";
import { PERMISSIONS } from "@/lib/permissions";
import { isUuid } from "@/lib/ids";
import { matchPeople, mentionParts, mentionQuery, toMentionTokens, type Mentionable } from "@/lib/mentions";
import type { Note, NoteThread } from "@/lib/notes";
import Avatar from "./Avatar";
import { ArrowUpIcon, ChatIcon, CheckIcon, ClockIcon, FilterIcon, MoreIcon, UndoIcon, XIcon } from "./icons";
import { usePlayer } from "./player";
import { usePopover } from "./use-popover";
import { useCan } from "./workspace-context";

// Session notes as threads: each top-level note collects a flat list of
// replies (one level; you reply in the thread, never to a reply). Newest
// thread first, under the box for a new note. Replies stay folded until you
// open the thread; the open thread shows them and its reply box. Type @ to
// mention someone who can open this workspace; the inbox links back here
// with ?note=<id>, which opens that thread and scrolls to the note. With a
// recording, a new note can be pinned to the moment the replay is at; the
// note's time then jumps the replay back there.

export type NoteViewer = { id: string; label: string };

/** Who can be mentioned, who's reading, and which note the URL points at. */
const Ctx = createContext<{ people: Mentionable[]; viewerId: string; focusId: string | null }>({ people: [], viewerId: "", focusId: null });

const FILTERS = [
  { id: "open", label: "Open", empty: "No open notes." },
  { id: "resolved", label: "Resolved", empty: "No resolved notes." },
  { id: "all", label: "All", empty: "No notes yet." },
] as const;
type Filter = (typeof FILTERS)[number]["id"];

/** Tallest the note box grows before it scrolls, px. */
const MAX_COMPOSER_HEIGHT = 160;

type Api = (method: "GET" | "POST" | "PATCH" | "DELETE", body?: object) => Promise<boolean>;

export default function NotesPanel({ sessionId, initial, viewer, people, canPin }: {
  sessionId: string;
  initial: NoteThread[];
  viewer: NoteViewer;
  people: Mentionable[];
  /** The session has a recording, so a note can be pinned to a moment of it. */
  canPin: boolean;
}) {
  const canWrite = useCan(PERMISSIONS.notesWrite);
  const canDeleteAny = useCan(PERMISSIONS.workspaceManage);
  const [threads, setThreads] = useState<NoteThread[]>(initial);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("open");
  const [activeId, setActiveId] = useState<string | null>(null);
  const noteParam = useSearchParams().get("note");
  const focusId = isUuid(noteParam) ? noteParam : null;

  /** Every change answers with the session's threads. */
  const api: Api = useCallback(async (method, body) => {
    setError(null);
    const res = await fetch(`/api/sessions/${sessionId}/annotations`, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    }).catch(() => null);
    if (!res) {
      setError("Couldn't reach Argus. Check your connection and try again.");
      return false;
    }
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

  // Open the linked note's thread (?note=<id>, from the inbox or an email) and
  // bring the note into view, once per link (not on every refresh of the threads).
  const shown = useRef<string | null>(null);
  useEffect(() => {
    if (!focusId || shown.current === focusId) return;
    const thread = threads.find((t) => t.id === focusId || t.replies.some((r) => r.id === focusId));
    if (!thread) return;
    shown.current = focusId;
    setActiveId(thread.id);
    if (thread.resolved) setFilter((f) => (f === "open" ? "all" : f));
    requestAnimationFrame(() => document.getElementById(`note-${focusId}`)?.scrollIntoView({ block: "center", behavior: "smooth" }));
  }, [focusId, threads]);

  const canDelete = (n: Note) => canWrite && (canDeleteAny || n.author.id === viewer.id);
  const openCount = threads.filter((t) => !t.resolved).length;
  const list = threads
    .filter((t) => (filter === "all" ? true : filter === "resolved" ? !!t.resolved : !t.resolved))
    .reverse();

  return (
    <Ctx.Provider value={{ people, viewerId: viewer.id, focusId }}>
    <div className="notes-panel">
      <div className="nc-head">
        <h2 className="nc-title">
          Notes{openCount > 0 && <span className="nc-count">{openCount}</span>}
        </h2>
        <FilterMenu value={filter} onChange={setFilter} />
      </div>

      <div className="nc-scroll">
        {canWrite ? (
          <div className="nc-new">
            <Composer placeholder="Add a note, @ to mention" pinnable={canPin} onSubmit={(note, atSec) => api("POST", { note, atSec })} />
          </div>
        ) : (
          <p className="nc-readonly">Read-only. You can read notes but not add them.</p>
        )}
        {error && <p className="nc-err" role="alert">{error}</p>}

        {list.length === 0 ? (
          <p className="nc-empty">
            <ChatIcon size={15} />
            {filter === "open" && threads.length > 0 ? "All resolved." : FILTERS.find((f) => f.id === filter)!.empty}
          </p>
        ) : (
          <ul className="nc-list">
            {list.map((t) => (
              <Thread
                key={t.id}
                thread={t}
                active={activeId === t.id}
                onActivate={() => setActiveId(t.id)}
                api={api}
                canWrite={canWrite}
                canDelete={canDelete}
              />
            ))}
          </ul>
        )}
      </div>
    </div>
    </Ctx.Provider>
  );
}

/** Open / Resolved / All, behind a funnel; the funnel stays lit off the default. */
function FilterMenu({ value, onChange }: { value: Filter; onChange: (f: Filter) => void }) {
  const pop = usePopover();
  return (
    <div className="nc-pop" ref={pop.ref}>
      <button
        type="button"
        className={`nc-icon${value !== "open" ? " on" : ""}`}
        title="Filter notes"
        aria-label="Filter notes"
        aria-haspopup="menu"
        aria-expanded={pop.open}
        onClick={pop.toggle}
      >
        <FilterIcon size={15} />
      </button>
      {pop.open && (
        <div className="pop nc-menu" role="menu">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              role="menuitemradio"
              aria-checked={value === f.id}
              className="pop-item"
              onClick={() => { onChange(f.id); pop.close(); }}
            >
              <span className="grow">{f.label}</span>
              {value === f.id && <CheckIcon size={14} />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** ⋯ with Delete, for notes you may delete. */
function MoreMenu({ label, onDelete }: { label: string; onDelete: () => void }) {
  const pop = usePopover();
  return (
    <div className="nc-pop" ref={pop.ref}>
      <button type="button" className="nc-icon" title="More" aria-label={`More actions for this ${label}`} aria-haspopup="menu" aria-expanded={pop.open} onClick={pop.toggle}>
        <MoreIcon size={15} />
      </button>
      {pop.open && (
        <div className="pop nc-menu" role="menu">
          <button type="button" role="menuitem" className="pop-item danger" onClick={() => { pop.close(); onDelete(); }}>
            Delete {label}
          </button>
        </div>
      )}
    </div>
  );
}

function Thread({ thread: t, active, onActivate, api, canWrite, canDelete }: {
  thread: NoteThread;
  active: boolean;
  onActivate: () => void;
  api: Api;
  canWrite: boolean;
  canDelete: (n: Note) => boolean;
}) {
  const n = t.replies.length;
  const replies = `${n} repl${n === 1 ? "y" : "ies"}`;

  const remove = (note: Note, isThread: boolean) => {
    const what = isThread && n ? `this thread and its ${replies}` : isThread ? "this note" : "this reply";
    if (window.confirm(`Delete ${what}?`)) api("DELETE", { annotationId: note.id });
  };

  return (
    <li className={`nc-thread${active ? " hot" : ""}${t.resolved ? " resolved" : ""}`} onClick={onActivate} onFocus={onActivate}>
      <NoteView
        note={t}
        atSec={t.atSec}
        icons={
          <>
            {canWrite && (t.resolved ? (
              <button type="button" className="nc-icon" title="Reopen" aria-label="Reopen thread" onClick={() => api("PATCH", { threadId: t.id, resolved: false })}>
                <UndoIcon size={15} />
              </button>
            ) : (
              <button type="button" className="nc-icon" title="Resolve" aria-label="Resolve thread" onClick={() => api("PATCH", { threadId: t.id, resolved: true })}>
                <CheckIcon size={15} />
              </button>
            ))}
            {canDelete(t) && <MoreMenu label={n ? "thread" : "note"} onDelete={() => remove(t, true)} />}
          </>
        }
      />
      {t.resolved && <p className="nc-resolved-by">Resolved by {t.resolved.by}</p>}

      {n > 0 && !active && (
        <button type="button" className="nc-show-replies">Show {replies}</button>
      )}

      {active && (n > 0 || (canWrite && !t.resolved)) && (
        <div className="nc-replies">
          {t.replies.map((r) => (
            <NoteView
              key={r.id}
              note={r}
              icons={canDelete(r) && <MoreMenu label="reply" onDelete={() => remove(r, false)} />}
            />
          ))}
          {canWrite && !t.resolved && (
            <Composer placeholder="Reply…" onSubmit={(note) => api("POST", { note, threadId: t.id })} />
          )}
        </div>
      )}
    </li>
  );
}

function NoteView({ note: n, atSec = null, icons }: { note: Note; atSec?: number | null; icons?: React.ReactNode }) {
  const { focusId, viewerId } = useContext(Ctx);
  const tz = useTimeZone();
  const { seek } = usePlayer();
  return (
    <div id={`note-${n.id}`} className={`nc-note${focusId === n.id ? " nc-focus" : ""}`}>
      <div className="nc-top">
        <Avatar name={n.author.name} url={n.author.avatarUrl} size="sm" />
        <span className="nc-name">
          {n.author.name}
          {n.author.id === viewerId && <span className="nc-you"> (You)</span>}
        </span>
        <time className="nc-when" dateTime={n.createdAt} title={fmtDate(n.createdAt, tz)} suppressHydrationWarning>
          {fmtAgo(n.createdAt)}
        </time>
        {icons && <span className="nc-icons">{icons}</span>}
      </div>
      <div className="nc-body">
        {atSec !== null && (
          <button type="button" className="nc-at" title="Play from here" onClick={(e) => { e.stopPropagation(); seek(atSec); }}>
            <ClockIcon size={12} />{fmtTimecode(atSec)}
          </button>
        )}
        {mentionParts(n.body).map((part, i) => typeof part === "string" ? part : (
          <span key={i} className={`mention${part.id === viewerId ? " me" : ""}`}>@{n.mentions[part.id] ?? "someone"}</span>
        ))}
      </div>
    </div>
  );
}

/**
 * A box that grows with its text. Enter sends, Shift+Enter is a new line,
 * Escape clears it. @ opens the list of people to mention.
 */
function Composer({ placeholder, pinnable = false, onSubmit }: {
  placeholder: string;
  /** Offer to pin the note to where the replay is. */
  pinnable?: boolean;
  onSubmit: (note: string, atSec: number | null) => Promise<boolean>;
}) {
  const { people } = useContext(Ctx);
  const player = usePlayer();
  const [atSec, setAtSec] = useState<number | null>(null);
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

  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, MAX_COMPOSER_HEIGHT)}px`;
  }, [note]);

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

  function clear() {
    setNote("");
    setAtSec(null);
    setPicked([]);
    setQuery(null);
  }

  async function submit() {
    if (!note.trim() || saving) return;
    setSaving(true);
    try {
      if (await onSubmit(toMentionTokens(note, picked), atSec)) clear();
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="nc-composer" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <div className="nc-field">
        <textarea
          ref={area}
          className="nc-input"
          rows={1}
          placeholder={placeholder}
          aria-label={placeholder}
          value={note}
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
            if (e.key === "Escape") { e.preventDefault(); clear(); e.currentTarget.blur(); }
          }}
          aria-autocomplete="list"
          aria-expanded={listOpen}
        />
        {note.trim() && (
          <button type="submit" className="nc-send" disabled={saving} title="Send (Enter)" aria-label="Send">
            <ArrowUpIcon size={14} strokeWidth={2.4} />
          </button>
        )}
      </div>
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
      {pinnable && (atSec === null ? (
        <button type="button" className="nc-pin" onMouseDown={(e) => e.preventDefault()} onClick={() => setAtSec(player.time())}>
          <ClockIcon size={12} />Pin to the current replay time
        </button>
      ) : (
        <button type="button" className="nc-at pinned" title="Unpin" aria-label={`Pinned at ${fmtTimecode(atSec)}; unpin`} onClick={() => setAtSec(null)}>
          <ClockIcon size={12} />{fmtTimecode(atSec)}<XIcon size={11} />
        </button>
      ))}
    </form>
  );
}
