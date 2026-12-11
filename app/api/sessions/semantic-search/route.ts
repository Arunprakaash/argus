import { NextRequest, NextResponse } from "next/server";
import { callerForWorkspace, isDenied } from "@/lib/api-auth";
import { PERMISSIONS } from "@/lib/permissions";
import { searchSessionsByMeaning, SemanticSearchDisabledError } from "@/lib/semantic-search";
import { jsonBody, serverError } from "@/lib/api-errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const { q, workspaceId } = await jsonBody(req);
  const caller = await callerForWorkspace(req, PERMISSIONS.transcriptsRead, typeof workspaceId === "string" ? workspaceId : null);
  if (isDenied(caller)) return caller;
  if (typeof q !== "string" || !q.trim()) return NextResponse.json({ sessions: [] });
  try {
    return NextResponse.json({ sessions: await searchSessionsByMeaning(caller.workspaceId, q) });
  } catch (e) {
    if (e instanceof SemanticSearchDisabledError) return NextResponse.json({ sessions: [], disabled: true });
    return serverError("POST sessions/semantic-search", e, "Search failed. Try again.");
  }
}
