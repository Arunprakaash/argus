import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { isUuid } from "@/lib/ids";
import { PERMISSIONS } from "@/lib/permissions";
import { VIEW_LIMITS, viewQuery } from "@/lib/saved-views-shape";
import { can, isDenied, workspaceForApi } from "@/lib/tenancy";
import { serverError } from "@/lib/api-errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ workspaceId: string }> };
const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });

/** Save the Sessions filter `query` as a view. Anyone who can see the workspace can save one for themselves; sharing needs notes:write. */
export async function POST(req: NextRequest, { params }: Ctx) {
  const r = await workspaceForApi((await params).workspaceId, PERMISSIONS.sessionsRead);
  if (isDenied(r)) return r;

  const body = (await req.json().catch(() => ({}))) as { name?: unknown; query?: unknown; shared?: unknown };
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const query = typeof body.query === "string" ? viewQuery(new URLSearchParams(body.query)) : "";
  const shared = body.shared === true;
  if (!name) return bad("Give the view a name.");
  if (name.length > VIEW_LIMITS.name) return bad(`Keep the name under ${VIEW_LIMITS.name} characters.`);
  if (!query) return bad("Pick a filter first.");
  if (query.length > VIEW_LIMITS.query) return bad("That filter is too long to save.");
  if (shared && !can(r.ws, PERMISSIONS.notesWrite)) return bad("You can save this view for yourself, but not share it.", 403);

  const { data, error } = await db()
    .from("saved_views")
    .insert({ workspace_id: r.ws.id, owner_id: r.viewer.id, name, query, shared })
    .select("id")
    .single();
  if (error) return serverError("POST workspaces/[workspaceId]/views", error);
  return NextResponse.json({ id: data.id });
}

/** Delete a view: your own, or (workspace admins) a shared one. */
export async function DELETE(req: NextRequest, { params }: Ctx) {
  const r = await workspaceForApi((await params).workspaceId, PERMISSIONS.sessionsRead);
  if (isDenied(r)) return r;

  const { id } = (await req.json().catch(() => ({}))) as { id?: unknown };
  if (!isUuid(id)) return bad("id required");
  const mineOrShared = can(r.ws, PERMISSIONS.workspaceManage) ? `owner_id.eq.${r.viewer.id},shared.eq.true` : `owner_id.eq.${r.viewer.id}`;
  const { data, error } = await db().from("saved_views").delete().eq("id", id).eq("workspace_id", r.ws.id).or(mineOrShared).select("id");
  if (error) return serverError("DELETE workspaces/[workspaceId]/views", error);
  if (!data?.length) return bad("You can only delete your own views.", 403);
  return NextResponse.json({ ok: true });
}
