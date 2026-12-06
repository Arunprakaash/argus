import { NextRequest, NextResponse } from "next/server";
import { generateApiKey } from "@/lib/api-key";
import { db } from "@/lib/db";
import { API_KEY_PRESETS, isApiKeyPreset, PERMISSIONS } from "@/lib/permissions";
import { isDenied, workspaceForApi } from "@/lib/tenancy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ workspaceId: string }> };
const COLUMNS = "id, name, key_prefix, created_at, last_used_at, scopes";

export async function POST(req: NextRequest, { params }: Ctx) {
  const r = await workspaceForApi((await params).workspaceId, PERMISSIONS.workspaceManage);
  if (isDenied(r)) return r;

  const { name, preset = "read" } = await req.json();
  if (typeof name !== "string" || !name.trim()) return NextResponse.json({ error: "name required" }, { status: 400 });
  if (!isApiKeyPreset(preset)) return NextResponse.json({ error: "Unknown key type." }, { status: 400 });

  const { key, prefix, hash } = generateApiKey();
  const { data, error } = await db()
    .from("api_keys")
    .insert({ workspace_id: r.ws.id, name: name.trim(), key_prefix: prefix, key_hash: hash, scopes: API_KEY_PRESETS[preset].scopes })
    .select(COLUMNS)
    .single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ key, api_key: data });
}

export async function DELETE(req: NextRequest, { params }: Ctx) {
  const r = await workspaceForApi((await params).workspaceId, PERMISSIONS.workspaceManage);
  if (isDenied(r)) return r;

  const { id } = await req.json();
  if (!id) return NextResponse.json({ error: "id required" }, { status: 400 });
  const { error } = await db().from("api_keys").delete().eq("id", id).eq("workspace_id", r.ws.id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
