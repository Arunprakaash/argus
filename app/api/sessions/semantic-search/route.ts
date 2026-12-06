import { NextRequest, NextResponse } from "next/server";
import { callerForWorkspace, isDenied } from "@/lib/api-auth";
import { PERMISSIONS } from "@/lib/permissions";
import { searchSessionsByMeaning, SemanticSearchDisabledError } from "@/lib/semantic-search";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const { q, workspaceId } = await req.json();
  const caller = await callerForWorkspace(req, PERMISSIONS.transcriptsRead, workspaceId);
  if (isDenied(caller)) return caller;
  if (!q?.trim()) return NextResponse.json({ sessions: [] });
  try {
    return NextResponse.json({ sessions: await searchSessionsByMeaning(caller.workspaceId, q) });
  } catch (e) {
    if (e instanceof SemanticSearchDisabledError) return NextResponse.json({ sessions: [], disabled: true });
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
