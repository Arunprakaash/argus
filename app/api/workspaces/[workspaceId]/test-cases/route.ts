import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { isUuid } from "@/lib/ids";
import { PERMISSIONS } from "@/lib/permissions";
import { can, isDenied, workspaceForApi } from "@/lib/tenancy";
import { serverError } from "@/lib/api-errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Delete a test case. Whoever saved it can; workspace admins can delete any. */
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ workspaceId: string }> }) {
  const r = await workspaceForApi((await params).workspaceId, PERMISSIONS.notesWrite);
  if (isDenied(r)) return r;

  const { id } = (await req.json().catch(() => ({}))) as { id?: unknown };
  if (!isUuid(id)) return NextResponse.json({ error: "id required" }, { status: 400 });
  let q = db().from("test_cases").delete().eq("id", id).eq("workspace_id", r.ws.id);
  if (!can(r.ws, PERMISSIONS.workspaceManage)) q = q.eq("created_by", r.viewer.id);
  const { data, error } = await q.select("id");
  if (error) return serverError("DELETE workspaces/[workspaceId]/test-cases", error);
  if (!data?.length) return NextResponse.json({ error: "You can only delete test cases you saved." }, { status: 403 });
  return NextResponse.json({ ok: true });
}
