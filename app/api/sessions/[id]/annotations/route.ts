import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { displayName } from "@/lib/people";
import { PERMISSIONS } from "@/lib/permissions";
import { can, isDenied, sessionForApi } from "@/lib/tenancy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const r = await sessionForApi(id, PERMISSIONS.notesWrite);
  if (isDenied(r)) return r;

  const { note } = await req.json();
  if (typeof note !== "string" || !note.trim()) return NextResponse.json({ error: "note required" }, { status: 400 });

  const { data, error } = await db()
    .from("annotations")
    .insert({ session_id: id, workspace_id: r.ws.id, note: note.trim(), author: displayName(r.viewer), author_id: r.viewer.id })
    .select("id, note, author, author_id, created_at")
    .single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json(data);
}

/** Authors delete their own notes; workspace admins can delete any. */
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const r = await sessionForApi(id, PERMISSIONS.notesWrite);
  if (isDenied(r)) return r;

  const { annotationId } = await req.json();
  let q = db().from("annotations").delete().eq("id", annotationId).eq("session_id", id).eq("workspace_id", r.ws.id);
  if (!can(r.ws, PERMISSIONS.workspaceManage)) q = q.eq("author_id", r.viewer.id);
  const { data, error } = await q.select("id");
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!data?.length) return NextResponse.json({ error: "You can only delete your own notes." }, { status: 403 });
  return NextResponse.json({ ok: true });
}
