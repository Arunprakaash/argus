import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { RecordingBucketMismatchError, RecordingNotFoundError, signInterviewRecording } from "@/lib/interview-recording";
import { callerForSession, isDenied } from "@/lib/api-auth";
import { PERMISSIONS } from "@/lib/permissions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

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

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!session) return NextResponse.json({ error: "session not found" }, { status: 404 });

  try {
    const signed = await signInterviewRecording(caller.workspaceId, session.metadata);
    return NextResponse.json(signed);
  } catch (err) {
    if (err instanceof RecordingNotFoundError) {
      return NextResponse.json({ error: err.message }, { status: 404 });
    }
    if (err instanceof RecordingBucketMismatchError) {
      return NextResponse.json({ error: err.message }, { status: 403 });
    }
    const msg = err instanceof Error ? err.message : "sign failed";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
