import { NextRequest, NextResponse } from "next/server";
import { PERMISSIONS } from "@/lib/permissions";
import { isDenied, workspaceForApi } from "@/lib/tenancy";
import { alertSubject, alertText, sampleAlert, sendResendEmail } from "@/lib/notifications";
import { getAgentProfile } from "@/lib/settings";
import { jsonBody } from "@/lib/api-errors";

export async function POST(req: NextRequest, { params }: { params: Promise<{ workspaceId: string }> }) {
  const r = await workspaceForApi((await params).workspaceId, PERMISSIONS.workspaceManage);
  if (isDenied(r)) return r;
  const { to } = await jsonBody(req);
  if (typeof to !== "string" || !to) return NextResponse.json({ error: "to required" }, { status: 400 });

  try {
    const alert = sampleAlert((await getAgentProfile(r.ws.id)).terms, null);
    await sendResendEmail(to, alertSubject(alert), alertText(alert));
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 502 });
  }
}
