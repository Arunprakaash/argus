import { NextRequest, NextResponse } from "next/server";
import { requireSessionOrApiKey } from "@/lib/api-key";
import { unauthorizedResponse } from "@/lib/auth-dashboard";
import { searchSessionsByMeaning, SemanticSearchDisabledError } from "@/lib/semantic-search";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  if (!(await requireSessionOrApiKey(req))) return unauthorizedResponse();
  const { q } = await req.json();
  if (!q?.trim()) return NextResponse.json({ sessions: [] });
  try {
    return NextResponse.json({ sessions: await searchSessionsByMeaning(q) });
  } catch (e) {
    if (e instanceof SemanticSearchDisabledError) return NextResponse.json({ sessions: [], disabled: true });
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
