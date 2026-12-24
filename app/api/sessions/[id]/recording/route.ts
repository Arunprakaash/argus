import { NextResponse } from "next/server";
import { callerForSession, isDenied } from "@/lib/api-auth";
import { PERMISSIONS } from "@/lib/permissions";
import { signAudioRecording } from "@/lib/session-media";
import { serverError } from "@/lib/api-errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Mint a short-lived signed URL for the session's audio recording.
// The raw bucket object is never exposed directly.
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const caller = await callerForSession(req, id, PERMISSIONS.transcriptsRead);
  if (isDenied(caller)) return caller;
  try {
    const signed = await signAudioRecording(caller.workspaceId, id);
    if (!signed) return NextResponse.json({ error: "no recording" }, { status: 404 });
    return NextResponse.json(signed);
  } catch (e) {
    return serverError("GET sessions/[id]/recording", e);
  }
}
