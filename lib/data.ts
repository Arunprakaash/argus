import { db } from "./db";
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

export type SessionFilters = {
  page?: number;
  q?: string;
  status?: string;
  period?: string;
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
  const { page = 1, q, status, period, tz = "UTC" } = filters;
  const from = (page - 1) * PAGE_SIZE;
  const to = from + PAGE_SIZE - 1;

  let query = db()
    .from("sessions")
    .select(
      "id, room_name, status, completion_reason, candidate_name, agent_name, interview_type, started_at, ended_at, duration_sec, created_at, annotations(count)",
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
  } else if (status && ["completed", "abandoned"].includes(status)) {
    query = query.eq("status", status);
  }

  const since = periodStart(period, tz);
  if (since) query = query.gte("created_at", since.toISOString());

  const { data, count, error } = await query;
  if (error) throw new Error(`listSessions: ${error.message}`);
  const sessions: SessionRow[] = (data ?? []).map((row) => {
    const { annotations, ...session } = row as typeof row & { annotations?: { count: number }[] };
    return {
      ...session,
      note_count: annotations?.[0]?.count ?? 0,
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

export async function getSessionDetail(id: string) {
  const supabase = db();
  // All reads are keyed by id, so issue them together instead of session-first.
  const [sessionRes, turns, flags, analyses, recordings, events, toolEvents, annotations] = await Promise.all([
    supabase.from("sessions").select("*").eq("id", id).maybeSingle(),
    supabase.from("transcript_turns").select("id, session_id, role, text, ts, interrupted").eq("session_id", id).order("ts"),
    supabase.from("flags").select("*").eq("session_id", id).order("ts"),
    supabase.from("analyses").select("*").eq("session_id", id),
    supabase.from("recordings").select("*").eq("session_id", id),
    supabase
      .from("events")
      .select("id, source, type, ts")
      .eq("session_id", id)
      .order("ts", { ascending: true })
      .limit(500),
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
    rec?.bucket_key
      ? supabase.storage
          .from(env.recordingsBucket())
          .createSignedUrl(rec.bucket_key, 600)
          .then(({ data }) => data?.signedUrl ?? null)
      : Promise.resolve(null),
    // No recording, AWS misconfig or invalid URL — page still loads without video.
    signInterviewRecording(session.metadata).catch(() => null),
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
    timeline: events.data ?? [],
    toolEvents: toolEvents.data ?? [],
    annotations: annotations.data ?? [],
  };
}
