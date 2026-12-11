// Test cases: calls worth keeping, each with what the agent should have done.
// The transcript is copied in when the case is saved (the snapshot), so a test
// case outlives its session: retention purge only clears session_id.
// Table and limits: supabase/migrations/0029_views_moments_test_cases.sql.

import { db } from "./db";
import { allRows } from "./db-pages";
import { anchorMs, mergeTranscript, offsetSec, type TurnRow } from "./transcript-timeline";
import type { WorkspaceId } from "./tenancy";

export * from "./test-case-shape";
import { SNAPSHOT_VERSION, type TestCase, type TestCaseSnapshot, type TestCaseSummary } from "./test-case-shape";

const SUMMARY_COLUMNS = "id, name, expected, session_id, created_by, created_at, candidate:snapshot->>candidate";

type SummaryRow = {
  id: string; name: string; expected: string; session_id: string | null;
  created_by: string | null; created_at: string; candidate: string | null;
};

const toSummary = (r: SummaryRow): TestCaseSummary => ({
  id: r.id, name: r.name, expected: r.expected, sessionId: r.session_id,
  candidate: r.candidate, createdBy: r.created_by, createdAt: r.created_at,
});

/** The session's call as a snapshot, or null when it isn't in this workspace. */
export async function snapshotSession(ws: WorkspaceId, sessionId: string): Promise<TestCaseSnapshot | null> {
  const { data: s, error } = await db()
    .from("sessions")
    .select("candidate_name, started_at, duration_sec, fixed_questions")
    .eq("id", sessionId)
    .eq("workspace_id", ws)
    .maybeSingle();
  if (error) throw new Error(`test case session: ${error.message}`);
  if (!s) return null;

  const rows = await allRows<TurnRow>("test case turns", (from, to) =>
    db()
      .from("transcript_turns")
      .select("id, role, text, ts, interrupted")
      .eq("session_id", sessionId)
      .eq("workspace_id", ws)
      .order("ts")
      .order("id")
      .range(from, to));
  const merged = mergeTranscript(rows, []);
  const anchor = anchorMs(s.started_at, merged);

  return {
    version: SNAPSHOT_VERSION,
    candidate: s.candidate_name,
    startedAt: s.started_at,
    durationSec: s.duration_sec,
    fixedQuestions: s.fixed_questions ?? [],
    turns: rows.map((t) => ({ role: t.role, text: t.text, atSec: offsetSec(t.ts, anchor), interrupted: !!t.interrupted })),
  };
}

export async function listTestCases(ws: WorkspaceId): Promise<TestCaseSummary[]> {
  const { data, error } = await db()
    .from("test_cases")
    .select(SUMMARY_COLUMNS)
    .eq("workspace_id", ws)
    .order("created_at", { ascending: false });
  if (error) throw new Error(`test cases: ${error.message}`);
  return ((data ?? []) as unknown as SummaryRow[]).map(toSummary);
}

export async function getTestCase(ws: WorkspaceId, id: string): Promise<TestCase | null> {
  const { data, error } = await db()
    .from("test_cases")
    .select(`${SUMMARY_COLUMNS}, snapshot`)
    .eq("workspace_id", ws)
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(`test case: ${error.message}`);
  if (!data) return null;
  const row = data as unknown as SummaryRow & { snapshot: TestCaseSnapshot };
  return { ...toSummary(row), snapshot: row.snapshot };
}

/** The test case saved from this session, if any. */
export async function testCaseIdForSession(ws: WorkspaceId, sessionId: string): Promise<string | null> {
  const { data, error } = await db()
    .from("test_cases")
    .select("id")
    .eq("workspace_id", ws)
    .eq("session_id", sessionId)
    .maybeSingle();
  if (error) throw new Error(`test case for session: ${error.message}`);
  return data?.id ?? null;
}
