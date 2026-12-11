import { after, NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { loadThreads } from "@/lib/data";
import { emailMentions, recordMentions } from "@/lib/mention-notify";
import { mentionIds } from "@/lib/mentions";
import { displayName } from "@/lib/people";
import { workspacePeople } from "@/lib/people-db";
import { NOTE_COLUMNS, NOTE_QUOTE_MAX, type NoteRow } from "@/lib/notes";
import { PERMISSIONS } from "@/lib/permissions";
import { can, isDenied, sessionForApi, type WorkspaceAccess } from "@/lib/tenancy";
import { serverError } from "@/lib/api-errors";

// Session notes as threads. Every change answers with the session's threads,
// so the panel shows what's stored (including other people's replies).

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_NOTE = 5000;
const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });

async function threadsResponse(sessionId: string, ws: WorkspaceAccess) {
  const { data, error } = await db().from("annotations").select(NOTE_COLUMNS).eq("session_id", sessionId).eq("workspace_id", ws.id);
  if (error) return serverError("? sessions/[id]/annotations", error);
  return NextResponse.json({ threads: await loadThreads((data ?? []) as NoteRow[]) });
}

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const r = await sessionForApi(id, PERMISSIONS.sessionsRead);
  if (isDenied(r)) return r;
  return threadsResponse(id, r.ws);
}

/**
 * Start a thread, or reply in one with `threadId`. A new thread may pin a moment
 * of the call (`atSec`, seconds from its start) and quote the transcript words it
 * is about (`quote`). Mentioned people get an inbox item and an email.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const r = await sessionForApi(id, PERMISSIONS.notesWrite);
  if (isDenied(r)) return r;

  const { note, threadId, atSec, quote } = (await req.json().catch(() => ({}))) as {
    note?: unknown; threadId?: unknown; atSec?: unknown; quote?: unknown;
  };
  const body = typeof note === "string" ? note.trim() : "";
  if (!body) return bad("Write something first.");
  if (body.length > MAX_NOTE) return bad(`Keep it under ${MAX_NOTE} characters.`);
  if (threadId !== undefined && typeof threadId !== "string") return bad("Unknown thread.");
  const pinned = atSec ?? null;
  if (pinned !== null && (typeof pinned !== "number" || !Number.isFinite(pinned) || pinned < 0)) return bad("That isn't a time in the call.");
  if (pinned !== null && threadId !== undefined) return bad("Only a new note can be pinned to a moment.");
  if (quote != null && typeof quote !== "string") return bad("That quote isn't text.");
  const quoted = typeof quote === "string" ? quote.trim().slice(0, NOTE_QUOTE_MAX) || null : null;
  if (quoted !== null && threadId !== undefined) return bad("Only a new note can quote the transcript.");

  // Only people who can open this workspace can be mentioned.
  const mentioned = mentionIds(body);
  const people = mentioned.length ? await workspacePeople(r.ws) : new Map();
  const notify = mentioned.filter((uid) => people.has(uid));

  const { data: row, error } = await db().from("annotations").insert({
    session_id: id,
    workspace_id: r.ws.id,
    parent_id: threadId ?? null,
    note: body,
    at_sec: pinned,
    quote: quoted,
    author: displayName(r.viewer),
    author_id: r.viewer.id,
  }).select("id").single();
  if (error) {
    if (error.code === "23503") return bad("That thread no longer exists.", 404); // not a note on this session
    if (error.code === "23514") return bad(error.message); // one-level trigger: replying to a reply
    return serverError("POST sessions/[id]/annotations", error, "Couldn't save the note. Try again.");
  }

  const noteId = row.id as string;
  const userIds = await recordMentions({ id: noteId, workspaceId: r.ws.id, authorId: r.viewer.id }, notify);
  after(() => emailMentions({ userIds, people, actor: displayName(r.viewer), body, sessionId: id, noteId, ws: r.ws }));
  return threadsResponse(id, r.ws);
}

/** Resolve or reopen a thread. */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const r = await sessionForApi(id, PERMISSIONS.notesWrite);
  if (isDenied(r)) return r;

  const { threadId, resolved } = (await req.json().catch(() => ({}))) as { threadId?: unknown; resolved?: unknown };
  if (typeof threadId !== "string" || typeof resolved !== "boolean") return bad("threadId and resolved required");

  const { data, error } = await db()
    .from("annotations")
    .update(resolved ? { resolved_at: new Date().toISOString(), resolved_by: r.viewer.id } : { resolved_at: null, resolved_by: null })
    .eq("id", threadId)
    .eq("session_id", id)
    .eq("workspace_id", r.ws.id)
    .is("parent_id", null)
    .select("id");
  if (error) return serverError("PATCH sessions/[id]/annotations", error);
  if (!data?.length) return bad("That thread no longer exists.", 404);
  return threadsResponse(id, r.ws);
}

/** Delete a note (a thread takes its replies with it). Authors delete their own; workspace admins any. */
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const r = await sessionForApi(id, PERMISSIONS.notesWrite);
  if (isDenied(r)) return r;

  const { annotationId } = (await req.json().catch(() => ({}))) as { annotationId?: unknown };
  if (typeof annotationId !== "string") return bad("annotationId required");
  let q = db().from("annotations").delete().eq("id", annotationId).eq("session_id", id).eq("workspace_id", r.ws.id);
  if (!can(r.ws, PERMISSIONS.workspaceManage)) q = q.eq("author_id", r.viewer.id);
  const { data, error } = await q.select("id");
  if (error) return serverError("DELETE sessions/[id]/annotations", error);
  if (!data?.length) return bad("You can only delete your own notes.", 403);
  return threadsResponse(id, r.ws);
}
