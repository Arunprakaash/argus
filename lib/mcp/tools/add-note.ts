import * as z from "zod/v4";
import { NOTE_MAX, NOTE_QUOTE_MAX, parseNewNote } from "../../notes";
import { insertNote } from "../../notes-write";
import { displayName } from "../../people";
import { peopleById } from "../../people-db";
import { PERMISSIONS } from "../../permissions";
import { sessionUrl } from "../config";
import { defineTool } from "../define";
import { invalid, ToolError } from "../errors";
import { SessionId } from "../schemas";

export default defineTool({
  name: "add_note",
  title: "Add QA note",
  description:
    "Leave a QA note on a session, as you. Start a thread (optionally pinned to a moment with `t`, " +
    "and quoting the transcript words it is about), or reply to a thread with `reply_to` (a note id from get_session). " +
    "Only add a note when the person you are working for asks you to.",
  permission: PERMISSIONS.notesWrite,
  scope: "session",
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  input: z.strictObject({
    session_id: SessionId,
    note: z.string().min(1).max(NOTE_MAX).describe("The note, plain text"),
    t: z.number().min(0).optional().describe("Pin a new thread to this moment, seconds from session start"),
    quote: z.string().max(NOTE_QUOTE_MAX).optional().describe("Transcript words a new thread is about, copied exactly"),
    reply_to: z.uuid().optional().describe("Reply in this thread instead of starting one (a note id from get_session)"),
  }),
  output: z.object({
    id: z.string().describe("The new note's id"),
    thread_id: z.string().describe("The thread it belongs to; pass as reply_to to continue it"),
    url: z.string().describe("Opens the session at the note"),
  }),
  async run({ session_id, note, t, quote, reply_to }, { principal, ws }) {
    // A note has a person as its author; an API key has none.
    if (principal.kind !== "user") throw new ToolError("API keys can't add notes. Connect as a person (OAuth) to write notes.");
    const parsed = parseNewNote({ note, atSec: t, quote, threadId: reply_to });
    if (!parsed.ok) throw invalid(parsed.error);

    const person = (await peopleById([principal.id])).get(principal.id);
    const saved = await insertNote(session_id, ws.id, { id: principal.id, name: displayName(person ?? { email: principal.label }) }, parsed.value);
    if (!saved.ok) throw new ToolError(saved.error);

    const threadId = parsed.value.threadId ?? saved.id;
    const url = new URL(sessionUrl(ws.ref, session_id));
    url.searchParams.set("note", saved.id);
    return {
      summary: parsed.value.threadId ? "Replied in the thread." : `Started a thread${parsed.value.atSec !== null ? ` at ${Math.round(parsed.value.atSec)}s` : ""}.`,
      data: { id: saved.id, thread_id: threadId, url: url.toString() },
      sessionId: session_id,
    };
  },
});
