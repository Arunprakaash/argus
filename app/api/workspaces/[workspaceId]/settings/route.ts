import { NextRequest, NextResponse } from "next/server";
import { PERMISSIONS } from "@/lib/permissions";
import { isWorkspaceSettingKey, setWorkspaceSetting } from "@/lib/settings";
import { isDenied, workspaceForApi } from "@/lib/tenancy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest, { params }: { params: Promise<{ workspaceId: string }> }) {
  const r = await workspaceForApi((await params).workspaceId, PERMISSIONS.workspaceManage);
  if (isDenied(r)) return r;
  const { key, value } = await req.json();
  if (!isWorkspaceSettingKey(key) || value === undefined) {
    return NextResponse.json({ error: "Unknown setting." }, { status: 400 });
  }
  try {
    await setWorkspaceSetting(r.ws.id, key, value);
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
