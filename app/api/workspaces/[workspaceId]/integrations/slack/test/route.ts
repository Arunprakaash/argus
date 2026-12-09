import { NextRequest, NextResponse } from "next/server";
import { PERMISSIONS } from "@/lib/permissions";
import { isDenied, workspaceForApi } from "@/lib/tenancy";
import { alertSlack, sampleAlert } from "@/lib/notifications";
import { getAgentProfile } from "@/lib/settings";

/** Sends a sample alert in the real format, so the channel shows what QA will get. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ workspaceId: string }> }) {
  const r = await workspaceForApi((await params).workspaceId, PERMISSIONS.workspaceManage);
  if (isDenied(r)) return r;
  const { webhook_url } = await req.json();
  if (!webhook_url) return NextResponse.json({ error: "webhook_url required" }, { status: 400 });

  const { terms } = await getAgentProfile(r.ws.id);
  const res = await fetch(webhook_url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(alertSlack(sampleAlert(terms, null))),
  });

  if (!res.ok) {
    const text = await res.text();
    return NextResponse.json({ error: `Slack returned ${res.status}: ${text}` }, { status: 502 });
  }
  return NextResponse.json({ ok: true });
}
