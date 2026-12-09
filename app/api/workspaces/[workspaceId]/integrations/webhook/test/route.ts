import { NextRequest, NextResponse } from "next/server";
import { PERMISSIONS } from "@/lib/permissions";
import { isDenied, workspaceForApi } from "@/lib/tenancy";
import { alertWebhook, sampleAlert } from "@/lib/notifications";
import { getAgentProfile } from "@/lib/settings";

export async function POST(req: NextRequest, { params }: { params: Promise<{ workspaceId: string }> }) {
  const r = await workspaceForApi((await params).workspaceId, PERMISSIONS.workspaceManage);
  if (isDenied(r)) return r;
  const { url } = await req.json();
  if (!url) return NextResponse.json({ error: "url required" }, { status: 400 });

  const payload = alertWebhook(sampleAlert((await getAgentProfile(r.ws.id)).terms, null), "00000000-0000-0000-0000-000000000000");
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...payload, test: true }),
  });

  if (!res.ok) {
    const text = await res.text();
    return NextResponse.json({ error: `Webhook returned ${res.status}: ${text}` }, { status: 502 });
  }
  return NextResponse.json({ ok: true });
}
