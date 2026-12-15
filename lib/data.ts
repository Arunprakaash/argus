import { db } from "./db";
import { PAGE_SIZE } from "./paging";
import { allRows } from "./db-pages";
import { buildActivity } from "./response-time";
import { env } from "./env";
import { priceUsage, usageFromLiveKit, type CostSummary } from "./pricing";
import { getAgentProfile, getLiveKitSettings } from "./settings";
import { toolLabel } from "./agent-profile";
import { ANY_ISSUE, issueCounts, type IssueCounts, type IssueFilter } from "./issues";
import { SIGNAL_FLAGS } from "./signals";
import { LIVE_IDLE_MS, liveCutoffIso } from "./live";
import { resolveWindow, type TimeWindow, type WindowFilter } from "./tz";
import { signInterviewRecording } from "./interview-recording";
import type { WorkspaceId } from "./tenancy";
import { peopleById } from "./people-db";
import { displayName } from "./people";
import type { TurnRow } from "./transcript-timeline";
import { NOTE_COLUMNS, notePeopleIds, toThreads, type NoteRow, type NoteThread } from "./notes";
import { countsFromRpc, type TrendBucket, type TrendPoint, type TrendRpcPoint, type Trends } from "./trends";

// Server-side data access for the dashboard (service-role; RLS-bypassing).
// Every function is scoped to one workspace; the WorkspaceId comes from an
// access check in lib/tenancy.ts.

export type SessionRow = {
  id: string;
  room_name: string;
  status: string;
  completion_reason: string | null;
  candidate_name: string | null;
  agent_name: string | null;
  interview_type: string | null;
  started_at: string | null;
  ended_at: string | null;
  duration_sec: number | null;
  created_at: string;
  note_count: number;
  flag_count: number;
  /** What's wrong with it, by kind (see lib/issues.ts). */
  issues: IssueCounts;
};

export type DashboardStats = {
  total: number;
  completed: number;
  abandoned: number;
  active: number;
  /** Completed sessions where the coverage re-check found fixed questions never asked. */
  missedQuestions: number;
  avgDurationSec: number | null;
  cost: CostSummary;
};

export const SESSION_STATUSES = ["active", "completed", "abandoned"] as const;
export type SessionStatus = (typeof SESSION_STATUSES)[number];

/** The analyses Argus shows. Older sessions may also hold issue_detection rows, no longer run or shown. */
export const ANALYSIS_KINDS = ["coverage_recheck", "completion", "quality"] as const;
export type AnalysisKind = (typeof ANALYSIS_KINDS)[number];

export type SessionFilters = WindowFilter & {
  page?: number;
  /** Rows per page; defaults to the dashboard's PAGE_SIZE. */
  pageSize?: number;
  /** Explicit row offset; overrides `page`. */
  offset?: number;
  q?: string;
  status?: string;
  /** Only sessions with at least one flag (of `flagType`, when set). */
  withFlags?: boolean;
  flagType?: string;
  /** Only sessions with this issue, or with any issue. */
  issue?: IssueFilter;
  /** Leave out sessions whose person goes by one of these names (the profile's test callers). */
  excludeCallers?: string[];
  /** Reviewer's IANA timezone; "today" means their local day. */
  tz?: string;
};

// PostgREST `or=(...)` uses commas/parens as syntax — strip them from user input.
function sanitizeSearch(q: string): string {
  return q.replace(/[,()%*\\]/g, " ").trim();
}

/** A PostgREST filter: column, operator, value. */
type Filter = [column: string, op: string, value: string];

/** Embedded analyses narrowed to a coverage re-check that found unasked questions. */
const missedFilters = (alias: string): Filter[] => [
  [`${alias}.kind`, "eq", "coverage_recheck"],
  [`${alias}.status`, "eq", "done"],
  [`${alias}.verdict->missing`, "neq", "[]"],
];
const SIGNAL_TYPES = `(${Object.values(SIGNAL_FLAGS).join(",")})`;

/**
 * The extra embeds and filters for an issue filter. Missed questions only
 * count on completed sessions, as in dashboard_stats; "any" is a flag of any
 * kind or that.
 */
function issueQuery(issue: IssueFilter | undefined): { join: string; filters: Filter[]; or?: string } {
  switch (issue) {
    case undefined:
      return { join: "", filters: [] };
    case "missed_questions":
      return { join: ", issue_match:analyses!inner(kind)", filters: [["status", "eq", "completed"], ...missedFilters("issue_match")] };
    case "other_flags":
      return { join: ", issue_match:flags!inner(type)", filters: [["issue_match.type", "not.in", SIGNAL_TYPES]] };
    case ANY_ISSUE:
      return {
        join: ", any_flag:flags(id), any_missed:analyses(id)",
        filters: missedFilters("any_missed"),
        or: "any_flag.not.is.null,and(any_missed.not.is.null,status.eq.completed)",
      };
    default:
      return { join: ", issue_match:flags!inner(type)", filters: [["issue_match.type", "eq", issue]] };
  }
}

export async function listSessions(
  ws: WorkspaceId,
  filters: SessionFilters = {},
): Promise<{ sessions: SessionRow[]; total: number }> {
  const { page = 1, pageSize = PAGE_SIZE, q, status, tz = "UTC" } = filters;
  const from = filters.offset ?? (page - 1) * pageSize;
  const to = from + pageSize - 1;
  const flagJoin = filters.withFlags || filters.flagType ? ", matched_flags:flags!inner(type)" : "";
  const issue = issueQuery(filters.issue);

  let query = db()
    .from("sessions")
    .select(
      "id, room_name, status, completion_reason, candidate_name, agent_name, interview_type, started_at, ended_at, duration_sec, created_at, " +
        `annotations(count), issue_flags:flags(type), coverage:analyses(missing:verdict->missing)${flagJoin}${issue.join}`,
      { count: "exact" },
    )
    .eq("workspace_id", ws)
    .eq("coverage.kind", "coverage_recheck")
    .eq("coverage.status", "done")
    .order("created_at", { ascending: false })
    .range(from, to);

  const term = q ? sanitizeSearch(q) : "";
  if (term) {
    query = query.or(`candidate_name.ilike.%${term}%,room_name.ilike.%${term}%`);
  }

  if (filters.excludeCallers?.length) {
    // `not.in` alone would also drop sessions with no name. Names hold no quotes (see validateAgentProfile).
    const names = filters.excludeCallers.map((n) => `"${n}"`).join(",");
    query = query.or(`candidate_name.is.null,candidate_name.not.in.(${names})`);
  }

  if (status === "active") {
    // Same definition as the "in progress" banner: still reporting, not ended.
    query = query.eq("status", "active").is("ended_at", null).gte("updated_at", liveCutoffIso());
  } else if (status && (SESSION_STATUSES as readonly string[]).includes(status)) {
    query = query.eq("status", status);
  }

  const win = resolveWindow(filters, tz);
  if (win.from) query = query.gte("created_at", win.from.toISOString());
  if (win.to) query = query.lte("created_at", win.to.toISOString());
  if (filters.flagType) query = query.eq("matched_flags.type", filters.flagType);
  for (const [column, op, value] of issue.filters) query = query.filter(column, op, value);
  if (issue.or) query = query.or(issue.or);

  const { data, count, error } = await query;
  if (error) throw new Error(`listSessions: ${error.message}`);
  const sessions: SessionRow[] = (data ?? []).map((row) => {
    const { annotations, issue_flags, coverage, matched_flags: _m, issue_match: _i, any_flag: _f, any_missed: _a, ...session } =
      row as unknown as Record<string, unknown> & {
        annotations?: { count: number }[];
        issue_flags?: { type: string }[];
        coverage?: { missing: unknown }[];
      };
    const flagTypes = (issue_flags ?? []).map((f) => f.type);
    const missing = coverage?.[0]?.missing;
    return {
      ...(session as unknown as Omit<SessionRow, "note_count" | "flag_count" | "issues">),
      note_count: annotations?.[0]?.count ?? 0,
      flag_count: flagTypes.length,
      issues: issueCounts({ status: String(session.status), flagTypes, missing: Array.isArray(missing) ? missing.length : 0 }),
    };
  });
  return { sessions, total: count ?? 0 };
}

type UsageRow = {
  type: string;
  model: string | null;
  input_tokens: number;
  cached_tokens?: number;
  output_tokens: number;
  characters: number;
  audio_sec: number;
};

/** A usage row aggregated in Postgres, as the pricing input. */
const usageLine = (u: UsageRow) => ({
  type: u.type,
  model: u.model ?? "unknown",
  inputTokens: Number(u.input_tokens) || 0,
  cachedTokens: Number(u.cached_tokens) || 0,
  outputTokens: Number(u.output_tokens) || 0,
  characters: Number(u.characters) || 0,
  audioSec: Number(u.audio_sec) || 0,
});

type StatsRpc = {
  total: number;
  completed: number;
  abandoned: number;
  active: number;
  missed_questions: number;
  avg_duration_sec: number | null;
  usage: UsageRow[];
};

/** A filter's window as the stats functions' bounds (null = open). */
function windowArgs({ from, to }: TimeWindow) {
  return { p_from: from?.toISOString() ?? null, p_to: to?.toISOString() ?? null };
}

/** Costs use the plan chosen in Integrations → LiveKit. */
const costPlan = async (ws: WorkspaceId) => (await getLiveKitSettings(ws)).plan;

// Aggregation happens in Postgres (public.dashboard_stats); pricing comes from
// LiveKit's published price list (lib/pricing.ts).
export async function getDashboardStats(
  ws: WorkspaceId,
  opts: WindowFilter & { tz?: string } = {},
): Promise<DashboardStats> {
  const [{ data, error }, plan] = await Promise.all([
    db().rpc("dashboard_stats", {
      p_workspace: ws,
      ...windowArgs(resolveWindow(opts, opts.tz ?? "UTC")),
      p_idle: `${LIVE_IDLE_MS / 1000} seconds`,
    }),
    costPlan(ws),
  ]);
  if (error) throw new Error(`dashboard_stats: ${error.message}`);
  const r = data as StatsRpc;

  const cost = await priceUsage((r.usage ?? []).map(usageLine), plan);

  return {
    total: Number(r.total) || 0,
    completed: Number(r.completed) || 0,
    abandoned: Number(r.abandoned) || 0,
    active: Number(r.active) || 0,
    missedQuestions: Number(r.missed_questions) || 0,
    avgDurationSec: r.avg_duration_sec != null ? Number(r.avg_duration_sec) : null,
    cost,
  };
}

/** Above this many days a trend is drawn per week instead of per day. */
const TREND_MAX_DAILY_BUCKETS = 92;

/** Session outcomes per day (or week) for Analytics; each bucket priced like the dashboard total. */
export async function getSessionTrends(ws: WorkspaceId, opts: WindowFilter & { tz?: string } = {}): Promise<Trends> {
  const tz = opts.tz ?? "UTC";
  const [{ data, error }, plan] = await Promise.all([
    db().rpc("session_trends", {
      p_workspace: ws,
      ...windowArgs(resolveWindow(opts, tz)),
      p_tz: tz,
      p_max_days: TREND_MAX_DAILY_BUCKETS,
    }),
    costPlan(ws),
  ]);
  if (error) throw new Error(`session_trends: ${error.message}`);
  const r = data as { bucket: TrendBucket; points: (TrendRpcPoint & { usage: UsageRow[] })[] };

  let costProblem: string | null = null;
  const points = await Promise.all(r.points.map(async (p): Promise<TrendPoint> => {
    const cost = p.usage.length ? await priceUsage(p.usage.map(usageLine), plan) : null;
    if (cost?.problem) costProblem = cost.problem;
    return {
      d: p.d,
      ...countsFromRpc(p),
      avgDurationSec: p.avg_duration_sec != null ? Number(p.avg_duration_sec) : null,
      costUsd: cost ? cost.totalUsd : 0,
    };
  }));
  return { bucket: r.bucket, points, costProblem };
}

/** One session's cost from the usage LiveKit reported for it. */
export async function getSessionCost(ws: WorkspaceId, metrics: { model_usage?: unknown } | null): Promise<CostSummary> {
  const usage = Array.isArray(metrics?.model_usage) ? (metrics!.model_usage as Record<string, unknown>[]) : [];
  return priceUsage(usage.map(usageFromLiveKit), await costPlan(ws));
}

type EventRow = { id: string; source: string; type: string; ts: string; payload: any };
type SessionFlagRow = { id: string; type: string; ts: string; data: unknown } & Record<string, unknown>;

/** All of one session's rows in a time-ordered child table, paged past the row cap. */
export function sessionRows<T>(
  ws: WorkspaceId,
  sessionId: string,
  table: "transcript_turns" | "flags" | "events",
  columns: string,
  opts: { excludeType?: string } = {},
): Promise<T[]> {
  return allRows<T>(table, (from, to) => {
    let q = db().from(table).select(columns).eq("session_id", sessionId).eq("workspace_id", ws);
    if (opts.excludeType) q = q.neq("type", opts.excludeType);
    return q.order("ts").order("id").range(from, to).overrideTypes<T[], { merge: false }>();
  });
}

export async function getSessionDetail(ws: WorkspaceId, id: string, opts: { media?: boolean } = {}) {
  const { media = true } = opts;
  const supabase = db();
  // All reads are keyed by id, so issue them together instead of session-first.
  const [sessionRes, turns, flags, analyses, recordings, events, annotations] = await Promise.all([
    supabase.from("sessions").select("*").eq("id", id).eq("workspace_id", ws).maybeSingle(),
    sessionRows<TurnRow & { session_id: string; interrupted: boolean }>(ws, id, "transcript_turns", "id, session_id, role, text, ts, interrupted"),
    sessionRows<SessionFlagRow>(ws, id, "flags", "*"),
    supabase.from("analyses").select("*").eq("session_id", id).eq("workspace_id", ws),
    supabase.from("recordings").select("*").eq("session_id", id).eq("workspace_id", ws),
    // Everything except interim STT transcripts (the bulk of rows; the
    // transcript_turns table already has the final text).
    sessionRows<EventRow>(ws, id, "events", "id, source, type, ts, payload", { excludeType: "user_input_transcribed" }),
    supabase.from("annotations").select(NOTE_COLUMNS).eq("session_id", id).eq("workspace_id", ws),
  ]);

  const session = sessionRes.data;
  if (!session) return null;

  // Sign the audio + video URLs and price the usage concurrently.
  const rec = (recordings.data ?? [])[0] as { bucket_key?: string } | undefined;
  const [recordingUrl, video, cost, profile] = await Promise.all([
    media && rec?.bucket_key
      ? supabase.storage
          .from(env.recordingsBucket())
          .createSignedUrl(rec.bucket_key, 600)
          .then(({ data }) => data?.signedUrl ?? null)
      : Promise.resolve(null),
    // No recording, AWS misconfig or invalid URL — page still loads without video.
    media ? signInterviewRecording(ws, session.metadata).catch(() => null) : Promise.resolve(null),
    getSessionCost(ws, session.metrics),
    getAgentProfile(ws),
  ]);
  const interviewVideoUrl: string | null = video?.url ?? null;
  const interviewVideoExpiresInSec = video?.expiresInSec ?? 600;

  const byKind: Record<string, any> = {};
  for (const a of analyses.data ?? []) byKind[(a as any).kind] = a;

  return {
    session,
    transcript: turns,
    flags,
    analyses: byKind,
    recordings: recordings.data ?? [],
    recordingUrl,
    interviewVideoUrl,
    interviewVideoExpiresInSec,
    // Visual timeline + response times, computed here so the client gets a
    // few KB instead of every raw payload.
    activity: buildActivity(events, {
      startedAt: session.started_at,
      endedAt: session.ended_at,
      flags,
      toolLabel: (name) => toolLabel(profile, name),
    }),
    timeline: events.map((e) => ({ id: e.id, source: e.source, type: e.type, ts: e.ts, summary: eventSummary(e) })),
    toolEvents: events.filter((e) => e.type === "function_tools_executed").map(({ id, ts, payload }) => ({ id, ts, payload })),
    threads: await loadThreads((annotations.data ?? []) as NoteRow[]),
    cost,
    /** How to read this workspace's agent (tool labels, judge, coverage). */
    profile,
  };
}

/** Note rows → threads with current author names and avatars. */
export async function loadThreads(rows: NoteRow[]): Promise<NoteThread[]> {
  return toThreads(rows, await peopleById(notePeopleIds(rows)), displayName);
}

/** One-line human summary of a raw event for the event log. */
function eventSummary(e: { type: string; payload?: any }): string {
  const p = e.payload ?? {};
  switch (e.type) {
    case "agent_state_changed":
    case "user_state_changed":
      return `${p.old_state ?? "?"} → ${p.new_state ?? "?"}`;
    case "conversation_item_added": {
      const it = p.item ?? {};
      if (it.type === "agent_handoff") return `handoff → ${it.new_agent_id ?? "agent"}`;
      const text = Array.isArray(it.content) ? it.content.filter((c: unknown) => typeof c === "string").join(" ") : "";
      return `${it.role ?? it.type ?? "item"}: ${text}`.slice(0, 160);
    }
    case "function_tools_executed":
      return (p.function_calls ?? []).map((c: any) => c?.name).filter(Boolean).join(", ");
    case "close":
      return p.reason ? String(p.reason) : "";
    case "participant_connected":
    case "participant_disconnected":
      return p.name || p.identity || "";
    case "data_received":
      return typeof p.payload_raw === "string" ? p.payload_raw.slice(0, 120) : "";
    case "agent_false_interruption":
      return p.resumed ? "resumed" : "";
    default:
      return "";
  }
}

export type ResponseTimeStats = {
  n: number;
  sessions: number;
  p50: number | null;
  p90: number | null;
  p99: number | null;
  over3: number | null;
  typical: { eot: number; llm: number; tts: number; other: number; n: number } | null;
  slow: { eot: number; llm: number; tts: number; other: number; n: number } | null;
  daily: { d: string; n: number; p50: number; p90: number }[];
  hist: { b: number; n: number }[];
  worst: { id: string; name: string | null; created_at: string; n: number; p50: number; max: number; slow: number }[];
};

/** Response-time aggregates for the period. Null if the RPC isn't deployed yet. */
export async function getResponseTimeStats(
  ws: WorkspaceId,
  opts: WindowFilter & { tz?: string } = {},
): Promise<ResponseTimeStats | null> {
  const tz = opts.tz ?? "UTC";
  const { data, error } = await db().rpc("response_time_stats", {
    p_workspace: ws,
    ...windowArgs(resolveWindow(opts, tz)),
    p_tz: tz,
  });
  if (error) {
    console.error("response_time_stats:", error.message);
    return null;
  }
  return data as ResponseTimeStats;
}

export type FlagRow = {
  session_id: string;
  candidate_name: string | null;
  type: string;
  ts: string | null;
  data: Record<string, unknown> | null;
  session_started_at: string | null;
};

/** Flags across sessions, newest first, with per-type counts for the same window. */
export async function listFlags(ws: WorkspaceId, opts: WindowFilter & { type?: string; tz?: string; limit: number; offset?: number }): Promise<{
  flags: FlagRow[];
  counts: { type: string; count: number }[];
  total: number;
}> {
  const win = resolveWindow(opts, opts.tz ?? "UTC");
  const offset = opts.offset ?? 0;

  let query = db()
    .from("flags")
    .select("session_id, type, ts, data, sessions!inner(candidate_name, started_at)", { count: "exact" })
    .eq("workspace_id", ws)
    .order("ts", { ascending: false, nullsFirst: false })
    .range(offset, offset + opts.limit - 1);
  if (opts.type) query = query.eq("type", opts.type);
  if (win.from) query = query.gte("ts", win.from.toISOString());
  if (win.to) query = query.lte("ts", win.to.toISOString());

  const [rows, counts] = await Promise.all([
    query,
    db().rpc("flag_counts", { p_workspace: ws, ...windowArgs(win) }),
  ]);
  if (rows.error) throw new Error(`listFlags: ${rows.error.message}`);
  if (counts.error) throw new Error(`flag_counts: ${counts.error.message}`);

  const flags: FlagRow[] = (rows.data ?? []).map((r) => {
    const row = r as unknown as { session_id: string; type: string; ts: string | null; data: Record<string, unknown> | null; sessions: { candidate_name: string | null; started_at: string | null } };
    return {
      session_id: row.session_id,
      candidate_name: row.sessions?.candidate_name ?? null,
      type: row.type,
      ts: row.ts,
      data: row.data,
      session_started_at: row.sessions?.started_at ?? null,
    };
  });
  return {
    flags,
    counts: ((counts.data ?? []) as { type: string; n: number }[]).map((c) => ({ type: c.type, count: Number(c.n) })),
    total: rows.count ?? 0,
  };
}
