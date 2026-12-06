import { NextRequest, NextResponse } from "next/server";
import { getInbox, markInboxRead } from "@/lib/inbox";
import { getAccess, getViewer } from "@/lib/tenancy";

// The signed-in person's mentions. PATCH { ids } or { all: true } marks read
// and answers with the updated inbox.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function respond() {
  const viewer = await getViewer();
  if (!viewer) return null;
  return NextResponse.json(await getInbox(viewer, await getAccess(viewer.id)));
}

export async function GET() {
  return (await respond()) ?? NextResponse.json({ error: "unauthorized" }, { status: 401 });
}

export async function PATCH(req: NextRequest) {
  const viewer = await getViewer();
  if (!viewer) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as { ids?: unknown; all?: unknown };
  const ids = Array.isArray(body.ids) ? body.ids.filter((x): x is string => typeof x === "string").slice(0, 100) : null;
  if (body.all !== true && !ids?.length) return NextResponse.json({ error: "ids or all required" }, { status: 400 });
  await markInboxRead(viewer, body.all === true ? "all" : ids!);
  return (await respond())!;
}
