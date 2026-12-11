import { NextRequest, NextResponse } from "next/server";
import { PERMISSIONS } from "@/lib/permissions";
import { isDenied, workspaceForApi } from "@/lib/tenancy";
import { alertSlack, sampleAlert } from "@/lib/notifications";
import { postJson } from "@/lib/outbound";
import { getAgentProfile } from "@/lib/settings";

/** Sends a sample alert in the real format, so the channel shows what QA will get. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ workspaceId: string }> }) {
  const r = await workspaceForApi((await params).workspaceId, PERMISSIONS.workspaceManage);
  if (isDenied(r)) return r;
  const { webhook_url } = (await req.json().catch(() => ({}))) as { webhook_url?: unknown };
  if (typeof webhook_url !== "string" || !webhook_url) {
    return NextResponse.json({ error: "webhook_url required" }, { status: 400 });
  }

  const { terms } = await getAgentProfile(r.ws.id);
  const sent = await postJson(webhook_url, alertSlack(sampleAlert(terms, null)));
  if (!sent.ok) return NextResponse.json({ error: `Slack: ${sent.error}` }, { status: 502 });
  return NextResponse.json({ ok: true });
}
