import { db } from "./db";
import type { NewNote } from "./notes";

// Saving a note, shared by the dashboard (API route) and MCP, so both store
// the same row and report the same problems.

export type NoteAuthor = { id: string; name: string };

export type SaveResult = { ok: true; id: string } | { ok: false; error: string; status: number };

export async function insertNote(sessionId: string, workspaceId: string, author: NoteAuthor, n: NewNote): Promise<SaveResult> {
  const { data, error } = await db().from("annotations").insert({
    session_id: sessionId,
    workspace_id: workspaceId,
    parent_id: n.threadId,
    note: n.note,
    at_sec: n.atSec,
    quote: n.quote,
    author: author.name,
    author_id: author.id,
  }).select("id").single();
  if (!error) return { ok: true, id: data.id as string };
  if (error.code === "23503") return { ok: false, error: "That thread no longer exists.", status: 404 }; // not a note on this session
  if (error.code === "23514") return { ok: false, error: error.message, status: 400 }; // one-level trigger: replying to a reply
  console.error("insertNote:", error.message);
  return { ok: false, error: "Couldn't save the note. Try again.", status: 500 };
}
