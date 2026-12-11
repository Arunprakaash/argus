import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { PERMISSIONS } from "@/lib/permissions";
import { isDenied, sessionForApi } from "@/lib/tenancy";
import { snapshotSession, TEST_CASE_LIMITS } from "@/lib/test-cases";
import { serverError } from "@/lib/api-errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });

/** Save this session as a test case: a name, what the agent should do, and a copy of the transcript. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const r = await sessionForApi(id, PERMISSIONS.notesWrite);
  if (isDenied(r)) return r;

  const body = (await req.json().catch(() => ({}))) as { name?: unknown; expected?: unknown };
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const expected = typeof body.expected === "string" ? body.expected.trim() : "";
  if (!name) return bad("Give the test case a name.");
  if (name.length > TEST_CASE_LIMITS.name) return bad(`Keep the name under ${TEST_CASE_LIMITS.name} characters.`);
  if (expected.length > TEST_CASE_LIMITS.expected) return bad(`Keep it under ${TEST_CASE_LIMITS.expected} characters.`);

  const snapshot = await snapshotSession(r.ws.id, id);
  if (!snapshot) return bad("not found", 404);

  const { data, error } = await db()
    .from("test_cases")
    .insert({ workspace_id: r.ws.id, session_id: id, name, expected, snapshot, created_by: r.viewer.id })
    .select("id")
    .single();
  if (error?.code === "23505") return bad("This session is already a test case.", 409);
  if (error) return serverError("POST sessions/[id]/test-case", error);
  return NextResponse.json({ id: data.id });
}
