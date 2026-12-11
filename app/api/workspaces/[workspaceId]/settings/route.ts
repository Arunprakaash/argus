import { NextRequest, NextResponse } from "next/server";
import { PERMISSIONS } from "@/lib/permissions";
import { isWorkspaceSettingKey, prepareWorkspaceSetting, setWorkspaceSetting } from "@/lib/settings";
import { isDenied, workspaceForApi } from "@/lib/tenancy";
import { jsonBody, serverError } from "@/lib/api-errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest, { params }: { params: Promise<{ workspaceId: string }> }) {
  const r = await workspaceForApi((await params).workspaceId, PERMISSIONS.workspaceManage);
  if (isDenied(r)) return r;
  const { key, value } = await jsonBody(req);
  if (!isWorkspaceSettingKey(key) || value === undefined) {
    return NextResponse.json({ error: "Unknown setting." }, { status: 400 });
  }
  try {
    const prepared = await prepareWorkspaceSetting(r.ws.id, key, value);
    if (!prepared.ok) return NextResponse.json({ error: prepared.error }, { status: 400 });
    await setWorkspaceSetting(r.ws.id, key, prepared.value);
  } catch (e) {
    return serverError(`POST settings ${key}`, e, "Couldn't save the setting. Try again.");
  }
  return NextResponse.json({ ok: true });
}
