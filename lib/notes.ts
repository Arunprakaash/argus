// Session notes are threads: a top-level note plus a flat list of replies
// (one level, see supabase/migrations/0021_note_threads.sql). Notes can
// @mention people (lib/mentions.ts).

import { mentionIds, mentionText } from "./mentions";

export type NoteAuthor = { id: string | null; name: string; avatarUrl: string | null };

export type Note = {
  id: string;
  /** Raw text; mentions are <@user-id> tokens. */
  body: string;
  /** Current names of the people the body mentions, by id. */
  mentions: Record<string, string>;
  author: NoteAuthor;
  createdAt: string;
};

export type NoteThread = Note & {
  /** The moment in the call the thread is about (seconds from its start), if pinned. */
  atSec: number | null;
  /** The transcript words the thread is about, when it was started from a selection. */
  quote: string | null;
  replies: Note[];
  resolved: { at: string; by: string } | null;
};

export type NoteRow = {
  id: string;
  note: string;
  author: string | null;
  author_id: string | null;
  parent_id: string | null;
  resolved_at: string | null;
  resolved_by: string | null;
  at_sec: number | null;
  quote: string | null;
  created_at: string;
};

/** Columns a NoteRow needs. */
export const NOTE_COLUMNS = "id, note, author, author_id, parent_id, resolved_at, resolved_by, at_sec, quote, created_at";

/** Longest quote a note keeps from the transcript (annotations_quote_len). */
export const NOTE_QUOTE_MAX = 500;
export const NOTE_MAX = 5000;

/** A note to save: a new thread, or a reply when `threadId` is set. */
export type NewNote = { note: string; threadId: string | null; atSec: number | null; quote: string | null };

/**
 * Check a new note from a request body. Only a new thread can be about a moment
 * (`atSec`, seconds from the call's start) or quote the transcript; a long quote
 * is cut to NOTE_QUOTE_MAX.
 */
export function parseNewNote(input: Record<string, unknown>): { ok: true; value: NewNote } | { ok: false; error: string } {
  const { note, threadId, atSec, quote } = input;
  const body = typeof note === "string" ? note.trim() : "";
  if (!body) return { ok: false, error: "Write something first." };
  if (body.length > NOTE_MAX) return { ok: false, error: `Keep it under ${NOTE_MAX} characters.` };
  if (threadId != null && typeof threadId !== "string") return { ok: false, error: "Unknown thread." };
  const reply = typeof threadId === "string";
  const at = atSec ?? null;
  if (at !== null && (typeof at !== "number" || !Number.isFinite(at) || at < 0)) return { ok: false, error: "That isn't a time in the call." };
  if (at !== null && reply) return { ok: false, error: "Only a new note can be pinned to a moment." };
  if (quote != null && typeof quote !== "string") return { ok: false, error: "That quote isn't text." };
  const quoted = typeof quote === "string" ? quote.trim().slice(0, NOTE_QUOTE_MAX) || null : null;
  if (quoted !== null && reply) return { ok: false, error: "Only a new note can quote the transcript." };
  return { ok: true, value: { note: body, threadId: reply ? threadId : null, atSec: at, quote: quoted } };
}

type Person = { name: string | null; email: string; avatarUrl: string | null };

/** Rows (any order) → threads oldest first, replies oldest first. */
export function toThreads(rows: NoteRow[], people: Map<string, Person>, nameOf: (p: Person) => string): NoteThread[] {
  const author = (r: NoteRow): NoteAuthor => {
    const p = r.author_id ? people.get(r.author_id) : undefined;
    return { id: r.author_id, name: p ? nameOf(p) : r.author || "QA", avatarUrl: p?.avatarUrl ?? null };
  };
  const mentions = (body: string) => Object.fromEntries(mentionIds(body).flatMap((id) => {
    const p = people.get(id);
    return p ? [[id, nameOf(p)]] : [];
  }));
  const note = (r: NoteRow): Note => ({ id: r.id, body: r.note, mentions: mentions(r.note), author: author(r), createdAt: r.created_at });
  const byTime = (a: { created_at: string }, b: { created_at: string }) => a.created_at.localeCompare(b.created_at);

  const replies = new Map<string, NoteRow[]>();
  for (const r of rows) if (r.parent_id) replies.set(r.parent_id, [...(replies.get(r.parent_id) ?? []), r]);

  return rows
    .filter((r) => !r.parent_id)
    .sort(byTime)
    .map((r) => {
      const by = r.resolved_by ? people.get(r.resolved_by) : undefined;
      return {
        ...note(r),
        atSec: r.at_sec,
        quote: r.quote,
        replies: (replies.get(r.id) ?? []).sort(byTime).map(note),
        resolved: r.resolved_at ? { at: r.resolved_at, by: by ? nameOf(by) : "someone" } : null,
      };
    });
}

/** People a set of rows refers to: authors, resolvers and @mentions. */
export const notePeopleIds = (rows: NoteRow[]) =>
  [...new Set(rows.flatMap((r) => [r.author_id, r.resolved_by, ...mentionIds(r.note)]).filter((x): x is string => !!x))];

/** A note as plain text, mentions written as "@Name". */
export const noteText = (n: Pick<Note, "body" | "mentions">) => mentionText(n.body, (id) => n.mentions[id]);
