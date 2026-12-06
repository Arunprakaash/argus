import { db } from "./db";
import { buildActivity } from "./response-time";
import { env } from "./env";
import { ModelInfoMap } from "llm-info";
import { ttsCostUsd, sttCostUsd } from "./cost";
import { LIVE_IDLE_MS, liveCutoffIso } from "./live";
import { periodStart } from "./tz";
import { signInterviewRecording } from "./interview-recording";

// Server-side data access for the dashboard (service-role; RLS-bypassing).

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
};

export type ModelUsageStat = {
  model: string;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  inputPricePerM: number;
  outputPricePerM: number;
};
export type TtsUsageStat = { model: string; chars: number; costUsd: number; pricePerMChars: number };
export type SttUsageStat = { durationSec: number; costUsd: number; pricePerMin: number };

export type DashboardStats = {
  total: number;
  completed: number;
  abandoned: number;
  active: number;
  withIssues: number;
  avgDurationSec: number | null;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalTtsChars: number;
  totalSttSec: number;
  estimatedCostUsd: number;
  llmByModel: ModelUsageStat[];
  ttsByModel: TtsUsageStat[];
  sttStats: SttUsageStat;
};

export const PAGE_SIZE = 9;

export const SESSION_STATUSES = ["active", "completed", "abandoned"] as const;
export type SessionStatus = (typeof SESSION_STATUSES)[number];

/** Allowed values of analyses.kind — mirrors the check constraint in 0001_init.sql. */
export const ANALYSIS_KINDS = ["coverage_recheck", "issue_detection", "completion", "quality"] as const;
export type AnalysisKind = (typeof ANALYSIS_KINDS)[number];

export type SessionFilters = {
  page?: number;
  /** Rows per page; defaults to the dashboard's PAGE_SIZE. */
  pageSize?: number;
  /** Explicit row offset; overrides `page`. */
  offset?: number;
  q?: string;
  status?: string;
  period?: string;
  /** Absolute bounds (ISO); `from` overrides `period`. */
  from?: string;
  to?: string;
  /** Only sessions with at least one flag (of `flagType`, when set). */
  withFlags?: boolean;
  flagType?: string;
  /** Reviewer's IANA timezone; "today" means their local day. */
  tz?: string;
};

// PostgREST `or=(...)` uses commas/parens as syntax — strip them from user input.
function sanitizeSearch(q: string): string {
  return q.replace(/[,()%*\\]/g, " ").trim();
}

export async function listSessions(
  filters: SessionFilters = {},
): Promise<{ sessions: SessionRow[]; total: number }> {
  const { page = 1, pageSize = PAGE_SIZE, q, status, period, tz = "UTC" } = filters;
  const from = filters.offset ?? (page - 1) * pageSize;
  const to = from + pageSize - 1;
  const flagJoin = filters.withFlags || filters.flagType ? ", matched_flags:flags!inner(type)" : "";

  let query = db()
    .from("sessions")
    .select(
      `id, room_name, status, completion_reason, candidate_name, agent_name, interview_type, started_at, ended_at, duration_sec, created_at, annotations(count), flags(count)${flagJoin}`,
      { count: "exact" },
    )
    .order("created_at", { ascending: false })
    .range(from, to);

  const term = q ? sanitizeSearch(q) : "";
  if (term) {
    query = query.or(`candidate_name.ilike.%${term}%,room_name.ilike.%${term}%`);
  }

  if (status === "active") {
    // Same definition as the "in progress" banner: still reporting, not ended.
    query = query.eq("status", "active").is("ended_at", null).gte("updated_at", liveCutoffIso());
  } else if (status && (SESSION_STATUSES as readonly string[]).includes(status)) {
    query = query.eq("status", status);
  }

  const since = filters.from ? new Date(filters.from) : periodStart(period, tz);
  if (since) query = query.gte("created_at", since.toISOString());
  if (filters.to) query = query.lte("created_at", new Date(filters.to).toISOString());
  if (filters.flagType) query = query.eq("matched_flags.type", filters.flagType);

  const { data, count, error } = await query;
  if (error) throw new Error(`listSessions: ${error.message}`);
  const sessions: SessionRow[] = (data ?? []).map((row) => {
    const { annotations, flags, matched_flags: _matched, ...session } = row as unknown as Record<string, unknown> & {
      annotations?: { count: number }[];
      flags?: { count: number }[];
      matched_flags?: unknown;
    };
    return {
      ...(session as unknown as Omit<SessionRow, "note_count" | "flag_count">),
      note_count: annotations?.[0]?.count ?? 0,
      flag_count: flags?.[0]?.count ?? 0,
    };
  });
  return { sessions, total: count ?? 0 };
}

type UsageRow = {
  type: string;
  model: string | null;
  input_tokens: number;
  output_tokens: number;
  characters: number;
  audio_sec: number;
};

type StatsRpc = {
  total: number;
  completed: number;
  abandoned: number;
  active: number;
  with_issues: number;
  avg_duration_sec: number | null;
  usage: UsageRow[];
};

// Aggregation happens in Postgres (public.dashboard_stats); only pricing is
// applied here because model prices live in the llm-info package.
export async function getDashboardStats(
  opts: { period?: string; tz?: string } = {},
): Promise<DashboardStats> {
  const since = periodStart(opts.period, opts.tz ?? "UTC");
  const { data, error } = await db().rpc("dashboard_stats", {
    p_from: since ? since.toISOString() : null,
    p_idle: `${LIVE_IDLE_MS / 1000} seconds`,
  });
  if (error) throw new Error(`dashboard_stats: ${error.message}`);
  const r = data as StatsRpc;

  let totalInputTokens = 0, totalOutputTokens = 0, totalTtsChars = 0, totalSttSec = 0;
  let estimatedCostUsd = 0;
  const llmMap: Record<string, ModelUsageStat> = {};
  const ttsMap: Record<string, TtsUsageStat> = {};
  let sttCost = 0;

  for (const u of r.usage ?? []) {
    const inp = Number(u.input_tokens) || 0;
    const out = Number(u.output_tokens) || 0;
    const chars = Number(u.characters) || 0;
    const secs = Number(u.audio_sec) || 0;
    if (u.type === "llm_usage") {
      const model = u.model ?? "unknown";
      const info = (ModelInfoMap as Record<string, any>)[model];
      const inPrice = info?.pricePerMillionInputTokens ?? 0;
      const outPrice = info?.pricePerMillionOutputTokens ?? 0;
      const cost = (inp * inPrice + out * outPrice) / 1_000_000;
      totalInputTokens += inp;
      totalOutputTokens += out;
      estimatedCostUsd += cost;
      const m = (llmMap[model] ??= { model, inputTokens: 0, outputTokens: 0, costUsd: 0, inputPricePerM: inPrice, outputPricePerM: outPrice });
      m.inputTokens += inp;
      m.outputTokens += out;
      m.costUsd += cost;
    } else if (u.type === "tts_usage") {
      const model = u.model ?? "tts-1";
      const pricePerMChars = model.includes("hd") ? 30 : 15;
      const cost = ttsCostUsd(model, chars);
      totalTtsChars += chars;
      estimatedCostUsd += cost;
      const m = (ttsMap[model] ??= { model, chars: 0, costUsd: 0, pricePerMChars });
      m.chars += chars;
      m.costUsd += cost;
    } else if (u.type === "stt_usage") {
      const cost = sttCostUsd(secs);
      totalSttSec += secs;
      sttCost += cost;
      estimatedCostUsd += cost;
    }
  }

  return {
    total: Number(r.total) || 0,
    completed: Number(r.completed) || 0,
    abandoned: Number(r.abandoned) || 0,
    active: Number(r.active) || 0,
    withIssues: Number(r.with_issues) || 0,
    avgDurationSec: r.avg_duration_sec != null ? Number(r.avg_duration_sec) : null,
    totalInputTokens, totalOutputTokens, totalTtsChars, totalSttSec, estimatedCostUsd,
    llmByModel: Object.values(llmMap),
    ttsByModel: Object.values(ttsMap),
    sttStats: { durationSec: totalSttSec, costUsd: sttCost, pricePerMin: 0.0059 },
  };
}

export async function getSessionDetail(id: string, opts: { media?: boolean } = {}) {
  const { media = true } = opts;
  const supabase = db();
  // All reads are keyed by id, so issue them together instead of session-first.
  const [sessionRes, turns, flags, analyses, recordings, events, toolEvents, annotations] = await Promise.all([
    supabase.from("sessions").select("*").eq("id", id).maybeSingle(),
    supabase.from("transcript_turns").select("id, session_id, role, text, ts, interrupted").eq("session_id", id).order("ts"),
    supabase.from("flags").select("*").eq("session_id", id).order("ts"),
    supabase.from("analyses").select("*").eq("session_id", id),
    supabase.from("recordings").select("*").eq("session_id", id),
    // Everything except interim STT transcripts (the bulk of rows; the
    // transcript_turns table already has the final text).
    supabase
      .from("events")
      .select("id, source, type, ts, payload")
      .eq("session_id", id)
      .neq("type", "user_input_transcribed")
      .order("ts", { ascending: true })
      .limit(5000),
    supabase
      .from("events")
      .select("id, ts, payload")
      .eq("session_id", id)
      .eq("type", "function_tools_executed")
      .order("ts", { ascending: true }),
    supabase
      .from("annotations")
      .select("id, note, author, created_at")
      .eq("session_id", id)
      .order("created_at", { ascending: true }),
  ]);

  const session = sessionRes.data;
  if (!session) return null;

  // Sign the audio + video URLs concurrently.
  const rec = (recordings.data ?? [])[0] as { bucket_key?: string } | undefined;
  const [recordingUrl, video] = await Promise.all([
    media && rec?.bucket_key
      ? supabase.storage
          .from(env.recordingsBucket())
          .createSignedUrl(rec.bucket_key, 600)
          .then(({ data }) => data?.signedUrl ?? null)
      : Promise.resolve(null),
    // No recording, AWS misconfig or invalid URL — page still loads without video.
    media ? signInterviewRecording(session.metadata).catch(() => null) : Promise.resolve(null),
  ]);
  const interviewVideoUrl: string | null = video?.url ?? null;
  const interviewVideoExpiresInSec = video?.expiresInSec ?? 600;

  const byKind: Record<string, any> = {};
  for (const a of analyses.data ?? []) byKind[(a as any).kind] = a;

  return {
    session,
    transcript: turns.data ?? [],
    flags: flags.data ?? [],
    analyses: byKind,
    recordings: recordings.data ?? [],
    recordingUrl,
    interviewVideoUrl,
    interviewVideoExpiresInSec,
    // Visual timeline + response times, computed here so the client gets a
    // few KB instead of every raw payload.
    activity: buildActivity(events.data ?? [], {
      startedAt: session.started_at,
      endedAt: session.ended_at,
      flags: (flags.data ?? []) as { type: string; ts: string }[],
    }),
    timeline: (events.data ?? []).map((e: any) => ({ id: e.id, source: e.source, type: e.type, ts: e.ts, summary: eventSummary(e) })),
    toolEvents: toolEvents.data ?? [],
    annotations: annotations.data ?? [],
  };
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
  opts: { period?: string; tz?: string } = {},
): Promise<ResponseTimeStats | null> {
  const tz = opts.tz ?? "UTC";
  const since = periodStart(opts.period, tz);
  const { data, error } = await db().rpc("response_time_stats", {
    p_from: since ? since.toISOString() : null,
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
export async function listFlags(opts: { type?: string; period?: string; tz?: string; limit: number; offset?: number }): Promise<{
  flags: FlagRow[];
  counts: { type: string; count: number }[];
  total: number;
}> {
  const tz = opts.tz ?? "UTC";
  const since = periodStart(opts.period, tz);
  const offset = opts.offset ?? 0;

  let query = db()
    .from("flags")
    .select("session_id, type, ts, data, sessions!inner(candidate_name, started_at)", { count: "exact" })
    .order("ts", { ascending: false, nullsFirst: false })
    .range(offset, offset + opts.limit - 1);
  if (opts.type) query = query.eq("type", opts.type);
  if (since) query = query.gte("ts", since.toISOString());

  const [rows, counts] = await Promise.all([
    query,
    db().rpc("flag_counts", { p_from: since ? since.toISOString() : null }),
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

/** The user's Argus role from public.profiles, or null when they have no profile. */
export async function getUserRole(userId: string): Promise<string | null> {
  const { data, error } = await db().from("profiles").select("role").eq("id", userId).maybeSingle();
  if (error) throw new Error(`getUserRole: ${error.message}`);
  return (data?.role as string | undefined) ?? null;
}
