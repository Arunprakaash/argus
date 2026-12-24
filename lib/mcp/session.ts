import * as z from "zod/v4";
import { getSessionDetail, ANALYSIS_KINDS } from "../data";
import { isLiveSession } from "../live";
import { STAGE_KEYS } from "../response-time";
import type { McpWorkspace } from "./auth";
import { sessionUrl } from "./config";
import { notFound } from "./errors";
import { noteText } from "../notes";
import { candidateName, clip, epochSec, replyStats, round, secondsFrom, speakerOf } from "./shape";

// Loading and summarising one session, shared by get_session and the
// argus://sessions/{id} resource.

export type SessionDetail = NonNullable<Awaited<ReturnType<typeof getSessionDetail>>>;

export async function loadSession(ws: McpWorkspace, id: string): Promise<SessionDetail> {
  const detail = await getSessionDetail(ws.id, id, { media: false });
  if (!detail) throw notFound("session", id, "search_sessions");
  return detail;
}

const Analysis = z.object({ status: z.string(), verdict: z.unknown(), model: z.string().nullable() });

export const SessionSummary = z.object({
  id: z.string(),
  candidate: z.string().nullable(),
  agent: z.string().nullable(),
  interview_type: z.string().nullable(),
  status: z.string(),
  completion_reason: z.string().nullable(),
  is_live: z.boolean(),
  started_at: z.string().nullable(),
  ended_at: z.string().nullable(),
  duration_sec: z.number().nullable(),
  turns: z.object({ candidate: z.number().int(), agent: z.number().int(), interrupted: z.number().int() }),
  analyses: z.partialRecord(z.enum(ANALYSIS_KINDS), Analysis),
  questions: z.object({
    total: z.number().int(),
    asked: z.number().int().nullable().describe("null until the coverage re-check is done"),
  }).nullable().describe("The fixed questions, when this agent has them"),
  flags: z.array(z.object({ type: z.string(), t: z.number().nullable() })),
  response_time: z.object({
    replies: z.number().int(),
    median_sec: z.number().nullable(),
    p90_sec: z.number().nullable(),
    slow: z.number().int(),
    very_slow: z.number().int(),
    slowest: z.object({ n: z.number().int(), sec: z.number(), cause: z.enum(STAGE_KEYS) }).nullable(),
  }),
  tools: z.array(z.object({ label: z.string(), count: z.number().int() })),
  notes: z.array(z.object({
    id: z.string().describe("Thread id; pass as reply_to to add_note to reply"),
    author: z.string().nullable(),
    note: z.string(),
    created_at: z.string(),
    resolved: z.boolean(),
    t: z.number().nullable().describe("The moment the note is pinned to, seconds from session start"),
    quote: z.string().nullable().describe("The transcript words the note is about, when it quotes them"),
    url: z.string().nullable().describe("Opens the replay at that moment"),
    replies: z.array(z.object({ author: z.string().nullable(), note: z.string(), created_at: z.string() })),
  })),
  url: z.string(),
});
export type SessionSummary = z.infer<typeof SessionSummary>;

type Row = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v : null);

export function toSessionSummary(ws: McpWorkspace, d: SessionDetail): SessionSummary {
  const s = d.session as Row;
  const start = d.activity.start ?? epochSec(str(s.started_at));
  const turns = d.transcript as { role: string; interrupted: boolean | null }[];
  const toolCounts = new Map<string, number>();
  for (const m of d.activity.markers) if (m.kind === "tool") toolCounts.set(m.label, (toolCounts.get(m.label) ?? 0) + 1);

  const analyses: SessionSummary["analyses"] = {};
  for (const kind of ANALYSIS_KINDS) {
    const a = d.analyses[kind] as Row | undefined;
    if (a) analyses[kind] = { status: String(a.status), verdict: a.verdict, model: str(a.model) };
  }

  const fixedQuestions = Array.isArray(s.fixed_questions) ? s.fixed_questions : [];
  const coverage = analyses.coverage_recheck;
  const missing = coverage?.status === "done" ? (coverage.verdict as { missing?: unknown[] } | null)?.missing : undefined;

  return {
    id: String(s.id),
    candidate: candidateName(str(s.candidate_name)),
    agent: str(s.agent_name),
    interview_type: str(s.interview_type),
    status: String(s.status),
    completion_reason: str(s.completion_reason),
    is_live: isLiveSession(s as { status?: string; ended_at?: string; updated_at?: string }),
    started_at: str(s.started_at),
    ended_at: str(s.ended_at),
    duration_sec: round(typeof s.duration_sec === "number" ? s.duration_sec : null, 0),
    turns: {
      candidate: turns.filter((t) => speakerOf(t.role) === "candidate").length,
      agent: turns.filter((t) => speakerOf(t.role) === "agent").length,
      interrupted: turns.filter((t) => t.interrupted).length,
    },
    analyses,
    questions: d.profile.coverage && fixedQuestions.length > 0
      ? { total: fixedQuestions.length, asked: Array.isArray(missing) ? fixedQuestions.length - missing.length : null }
      : null,
    flags: (d.flags as { type: string; ts: string | null }[]).map((f) => ({ type: f.type, t: secondsFrom(start, f.ts) })),
    response_time: replyStats(d.activity.replies),
    tools: [...toolCounts].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count),
    notes: d.threads.map((t) => ({
      id: t.id,
      author: t.author.name,
      note: clip(noteText(t), 1000),
      created_at: t.createdAt,
      resolved: t.resolved !== null,
      t: t.atSec,
      quote: t.quote,
      url: t.atSec !== null ? sessionUrl(ws.ref, String(s.id), { at: t.atSec }) : null,
      replies: t.replies.map((r) => ({ author: r.author.name, note: clip(noteText(r), 1000), created_at: r.createdAt })),
    })),
    url: sessionUrl(ws.ref, String(s.id)),
  };
}

