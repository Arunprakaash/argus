import { NextRequest, NextResponse } from "next/server";
import { PERMISSIONS } from "@/lib/permissions";
import { isDenied, workspaceForApi } from "@/lib/tenancy";
import { alertWebhook, sampleAlert } from "@/lib/notifications";
import { postJson } from "@/lib/outbound";
import { getAgentProfile } from "@/lib/settings";

/** A session id that can't exist, so receivers can tell a test from a real alert. */
const TEST_SESSION_ID = "00000000-0000-0000-0000-000000000000";

export async function POST(req: NextRequest, { params }: { params: Promise<{ workspaceId: string }> }) {
  const r = await workspaceForApi((await params).workspaceId, PERMISSIONS.workspaceManage);
  if (isDenied(r)) return r;
  const { url } = (await req.json().catch(() => ({}))) as { url?: unknown };
  if (typeof url !== "string" || !url) return NextResponse.json({ error: "url required" }, { status: 400 });

  const payload = alertWebhook(sampleAlert((await getAgentProfile(r.ws.id)).terms, null), TEST_SESSION_ID);
  const sent = await postJson(url, { ...payload, test: true });
  if (!sent.ok) return NextResponse.json({ error: `Webhook: ${sent.error}` }, { status: 502 });
  return NextResponse.json({ ok: true });
}
