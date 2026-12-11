import { NextResponse } from "next/server";
import { callerForWorkspace, isDenied } from "@/lib/api-auth";
import { db } from "@/lib/db";
import { PERMISSIONS } from "@/lib/permissions";
import { serverError } from "@/lib/api-errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// List a workspace's sessions, newest first. Supports ?status= and ?limit=.
// A workspace API key (Authorization: Bearer argus_…) picks its own workspace;
// a dashboard user passes ?workspace=<id>.
export async function GET(req: Request) {
  const url = new URL(req.url);
  const caller = await callerForWorkspace(req, PERMISSIONS.sessionsRead, url.searchParams.get("workspace"));
  if (isDenied(caller)) return caller;
  const status = url.searchParams.get("status");
  const limit = Math.min(Number(url.searchParams.get("limit") ?? 50), 200);

  let q = db()
    .from("sessions")
    .select(
      "id, room_name, status, completion_reason, candidate_name, agent_name, interview_type, started_at, ended_at, duration_sec, created_at",
    )
    .eq("workspace_id", caller.workspaceId)
    .order("created_at", { ascending: false })
    .limit(limit);

  if (status) q = q.eq("status", status);

  const { data, error } = await q;
  if (error) return serverError("GET sessions", error);
  return NextResponse.json({ sessions: data });
}
