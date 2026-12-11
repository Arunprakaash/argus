import { NextResponse } from "next/server";
import { callerForSession, isDenied } from "@/lib/api-auth";
import { PERMISSIONS } from "@/lib/permissions";
import { db } from "@/lib/db";
import { sessionRows } from "@/lib/data";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Full session detail: metadata, transcript, flags, analyses, recording ref,
// and the raw event timeline. Requires dashboard session or read-only API key.
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const caller = await callerForSession(req, id, PERMISSIONS.transcriptsRead);
  if (isDenied(caller)) return caller;
  const ws = caller.workspaceId;
  const supabase = db();

  const { data: session, error } = await supabase
    .from("sessions")
    .select("*")
    .eq("id", id)
    .eq("workspace_id", ws)
    .single();
  if (error || !session) {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }

  const [turns, flags, analyses, recordings, events] = await Promise.all([
    sessionRows(ws, id, "transcript_turns", "*"),
    sessionRows(ws, id, "flags", "*"),
    supabase.from("analyses").select("*").eq("session_id", id).eq("workspace_id", ws),
    supabase.from("recordings").select("*").eq("session_id", id).eq("workspace_id", ws),
    sessionRows(ws, id, "events", "id, source, type, ts, payload"),
  ]);

  return NextResponse.json({
    session,
    transcript: turns,
    flags,
    analyses: analyses.data ?? [],
    recordings: recordings.data ?? [],
    timeline: events,
  });
}
