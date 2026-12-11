import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { RecordingBucketMismatchError, RecordingNotFoundError, signInterviewRecording } from "@/lib/interview-recording";
import { callerForSession, isDenied } from "@/lib/api-auth";
import { PERMISSIONS } from "@/lib/permissions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The saved file's name: the session id keeps downloads of different calls apart. */
const downloadName = (sessionId: string) => `recording-${sessionId}.mp4`;

// GET → { url, expiresInSec } for the player. GET ?download=1 → redirect to a
// link that saves the file (a cross-origin <a download> would just play it).
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const caller = await callerForSession(req, id, PERMISSIONS.transcriptsRead);
  if (isDenied(caller)) return caller;
  const { data: session, error } = await db()
    .from("sessions")
    .select("metadata")
    .eq("id", id)
    .eq("workspace_id", caller.workspaceId)
    .maybeSingle();

  if (error) {
    console.error("interview-recording: session lookup failed:", error.message);
    return NextResponse.json({ error: "Couldn't load the recording. Try again." }, { status: 500 });
  }
  if (!session) return NextResponse.json({ error: "session not found" }, { status: 404 });

  try {
    const download = new URL(req.url).searchParams.get("download") === "1";
    const signed = await signInterviewRecording(caller.workspaceId, session.metadata, download ? { downloadAs: downloadName(id) } : {});
    return download ? NextResponse.redirect(signed.url) : NextResponse.json(signed);
  } catch (err) {
    if (err instanceof RecordingNotFoundError) {
      return NextResponse.json({ error: err.message }, { status: 404 });
    }
    if (err instanceof RecordingBucketMismatchError) {
      return NextResponse.json({ error: err.message }, { status: 403 });
    }
    console.error("interview-recording: signing failed:", err);
    return NextResponse.json({ error: "Couldn't load the recording. Try again." }, { status: 500 });
  }
}
