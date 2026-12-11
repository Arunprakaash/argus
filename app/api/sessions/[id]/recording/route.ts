import { NextResponse } from "next/server";
import { callerForSession, isDenied } from "@/lib/api-auth";
import { PERMISSIONS } from "@/lib/permissions";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { serverError } from "@/lib/api-errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Mint a short-lived signed URL for the session's audio recording.
// The raw bucket object is never exposed directly.
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const caller = await callerForSession(req, id, PERMISSIONS.transcriptsRead);
  if (isDenied(caller)) return caller;
  const supabase = db();

  const { data: rec, error } = await supabase
    .from("recordings")
    .select("bucket_key")
    .eq("session_id", id)
    .eq("workspace_id", caller.workspaceId)
    .eq("kind", "audio")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) return serverError("GET sessions/[id]/recording", error);
  if (!rec) return NextResponse.json({ error: "no recording" }, { status: 404 });

  const { data: signed, error: signErr } = await supabase.storage
    .from(env.recordingsBucket())
    .createSignedUrl(rec.bucket_key, 60 * 10); // 10 minutes
  if (signErr || !signed) {
    return NextResponse.json({ error: signErr?.message ?? "sign failed" }, { status: 500 });
  }
  return NextResponse.json({ url: signed.signedUrl, expiresInSec: 600 });
}
