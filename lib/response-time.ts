// Response time ("e2e latency") and conversation activity, derived from the
// LiveKit events the observer SDK already forwards.
//
// LiveKit attaches a MetricsReport to every ChatMessage (conversation_item_added):
//   user items:      end_of_turn_delay, transcription_delay, started/stopped_speaking_at
//   assistant items: e2e_latency, llm_node_ttft, tts_node_ttfb, started/stopped_speaking_at
// e2e_latency = agent started speaking − user stopped speaking, and it splits into
//   end_of_turn_delay (endpointing wait) + llm_node_ttft + tts_node_ttfb (+ anything
//   the timers don't cover: tool calls, retries).

export const STAGE_KEYS = ["eot", "llm", "tts", "other"] as const;
export type StageKey = (typeof STAGE_KEYS)[number];

/** `color` is a solid swatch (lines, tooltip keys); `fill` paints areas. The
 *  endpointing wait is a fixed pause, so it is a hatched neutral and the
 *  stages the agent actually spends time on carry the hues. */
export const STAGES: { key: StageKey; label: string; short: string; color: string; fill: string }[] = [
  { key: "eot", label: "Waiting for the candidate to finish (fixed pause)", short: "Waiting", color: "var(--rt-wait)", fill: "var(--rt-wait-fill)" },
  { key: "llm", label: "Model's first word", short: "Model", color: "var(--rt-model)", fill: "var(--rt-model)" },
  { key: "tts", label: "Voice's first audio", short: "Voice", color: "var(--rt-voice)", fill: "var(--rt-voice)" },
  { key: "other", label: "Tools & other", short: "Tools/other", color: "var(--rt-other)", fill: "var(--rt-other)" },
];

/** LiveKit's own console marks ≥ 1 s red; for this agent 3 s / 5 s separate the outliers. */
export const SLOW_SEC = 3;
export const VERY_SLOW_SEC = 5;

export const LATENCY_LEVELS = ["ok", "slow", "very_slow"] as const;
export type LatencyLevel = (typeof LATENCY_LEVELS)[number];
export function latencyLevel(sec: number): LatencyLevel {
  return sec >= VERY_SLOW_SEC ? "very_slow" : sec >= SLOW_SEC ? "slow" : "ok";
}

export type Reply = {
  n: number;            // 1-based agent reply number
  waitFrom: number;     // epoch s — candidate stopped speaking
  at: number;           // epoch s — agent started speaking
  e2e: number;
  eot: number;
  llm: number;
  tts: number;
  other: number;
  tools: string[];      // tool calls that ran inside this wait
  text: string;         // what the agent said
  userText: string;     // the candidate's words just before
};

export type Segment = { lane: "candidate" | "agent"; kind: "speaking" | "thinking" | "away"; from: number; to: number; text?: string };
/** Event kinds on the timeline, in display order. */
export const MARKER_KINDS = ["tool", "interruption", "flag", "vision", "room", "close"] as const;
export type MarkerKind = (typeof MARKER_KINDS)[number];
export const MARKER_NAME: Record<MarkerKind, string> = {
  tool: "Tool call", interruption: "Interruption", flag: "Flag", vision: "Proctoring", room: "Room", close: "Session closed",
};
export type Marker = { at: number; kind: MarkerKind; label: string; detail?: string };

export type Activity = {
  start: number;        // epoch s
  end: number;          // epoch s
  segments: Segment[];
  markers: Marker[];
  replies: Reply[];
};

type RawEvent = { id?: string | number; type: string; ts: string; payload?: any };

const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const at = (e: RawEvent) => n(e.payload?.created_at) ?? new Date(e.ts).getTime() / 1000;

function itemText(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) return content.filter((c) => typeof c === "string").join(" ");
  return "";
}

export const TOOL_LABELS: Record<string, string> = {
  handle_out_of_context: "Out of context",
  handle_profanity: "Profanity detected",
  handle_prompt_injection: "Prompt injection attempt",
  postpone_interview: "Candidate tried to postpone",
  complete_interview: "Interview completed",
  give_candidate_time: "Gave candidate time",
};
export const toolLabel = (name: string) => TOOL_LABELS[name] ?? name;

export function buildActivity(events: RawEvent[], opts: { startedAt?: string | null; endedAt?: string | null; flags?: { type: string; ts: string }[] } = {}): Activity {
  const sorted = [...events].sort((a, b) => at(a) - at(b));

  // ── replies (response time)
  const replies: Reply[] = [];
  const toolCalls: { at: number; names: string[] }[] = [];
  for (const e of sorted) {
    if (e.type === "function_tools_executed") {
      toolCalls.push({ at: at(e), names: (e.payload?.function_calls ?? []).map((c: any) => String(c?.name ?? "")).filter(Boolean) });
    }
  }
  let lastUser: { m: any; text: string } | null = null;
  let assistantCount = 0;
  for (const e of sorted) {
    if (e.type !== "conversation_item_added") continue;
    const item = e.payload?.item;
    if (!item || (item.role !== "user" && item.role !== "assistant")) continue;
    const m = item.metrics ?? {};
    if (item.role === "user") { lastUser = { m, text: itemText(item.content) }; continue; }
    assistantCount++;
    const e2e = n(m.e2e_latency);
    if (e2e == null) continue;
    const eot = n(lastUser?.m?.end_of_turn_delay) ?? 0;
    const llm = n(m.llm_node_ttft) ?? 0;
    const tts = n(m.tts_node_ttfb) ?? 0;
    const startedAt = n(m.started_speaking_at) ?? at(e);
    const waitFrom = n(lastUser?.m?.stopped_speaking_at) ?? startedAt - e2e;
    const tools = toolCalls.filter((t) => t.at > waitFrom && t.at <= startedAt).flatMap((t) => t.names);
    replies.push({
      n: assistantCount, waitFrom, at: startedAt, e2e, eot, llm, tts,
      other: Math.max(0, e2e - eot - llm - tts),
      tools: [...new Set(tools)],
      text: itemText(item.content).slice(0, 400),
      userText: (lastUser?.text ?? "").slice(-400),
    });
  }

  // ── speech segments (with text) from conversation items
  const segments: Segment[] = [];
  for (const e of sorted) {
    if (e.type !== "conversation_item_added") continue;
    const item = e.payload?.item;
    const m = item?.metrics;
    const from = n(m?.started_speaking_at), to = n(m?.stopped_speaking_at);
    if (!item || from == null || to == null || to <= from) continue;
    if (item.role !== "user" && item.role !== "assistant") continue;
    segments.push({ lane: item.role === "user" ? "candidate" : "agent", kind: "speaking", from, to, text: itemText(item.content).slice(0, 400) });
  }

  // ── thinking / away from state changes
  const stateRuns = (type: string, lane: Segment["lane"], state: string, kind: Segment["kind"]) => {
    let openAt: number | null = null;
    for (const e of sorted) {
      if (e.type !== type) continue;
      const ns = e.payload?.new_state;
      if (ns === state && openAt == null) openAt = at(e);
      else if (ns !== state && openAt != null) { segments.push({ lane, kind, from: openAt, to: at(e) }); openAt = null; }
    }
  };
  stateRuns("agent_state_changed", "agent", "thinking", "thinking");
  stateRuns("user_state_changed", "candidate", "away", "away");

  // ── point events
  const markers: Marker[] = [];
  for (const e of sorted) {
    const t = at(e), p = e.payload ?? {};
    switch (e.type) {
      case "function_tools_executed":
        for (const c of p.function_calls ?? []) markers.push({ at: t, kind: "tool", label: toolLabel(String(c?.name ?? "tool")), detail: typeof c?.arguments === "string" ? c.arguments.slice(0, 200) : undefined });
        break;
      case "agent_false_interruption":
        markers.push({ at: t, kind: "interruption", label: "False interruption", detail: p.resumed ? "Agent resumed speaking" : undefined });
        break;
      case "participant_connected":
        markers.push({ at: t, kind: "room", label: `${p.name || "Participant"} joined` });
        break;
      case "participant_disconnected":
        markers.push({ at: t, kind: "room", label: `${p.name || "Participant"} left` });
        break;
      case "data_received":
        markers.push({ at: t, kind: "room", label: "Data message", detail: typeof p.payload_raw === "string" ? p.payload_raw.slice(0, 120) : undefined });
        break;
      case "close":
        markers.push({ at: t, kind: "close", label: "Session closed", detail: p.reason ? String(p.reason).replace(/_/g, " ") : undefined });
        break;
      default:
        if (e.type.startsWith("vision_")) markers.push({ at: t, kind: "vision", label: e.type.replace(/^vision_/, "").replace(/_/g, " ") });
    }
  }
  for (const f of opts.flags ?? []) {
    markers.push({ at: new Date(f.ts).getTime() / 1000, kind: "flag", label: f.type.replace(/_/g, " ") });
  }

  const times = sorted.map(at);
  const start = opts.startedAt ? Math.min(new Date(opts.startedAt).getTime() / 1000, times[0] ?? Infinity) : times[0] ?? 0;
  const lastT = Math.max(times[times.length - 1] ?? start, ...segments.map((s) => s.to));
  const end = opts.endedAt ? Math.max(new Date(opts.endedAt).getTime() / 1000, lastT) : lastT;
  // A missing "close" can leave a thinking/away run open; nothing to draw then.
  return { start, end: Math.max(end, start + 1), segments, markers, replies };
}

export function quantile(values: number[], p: number): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const i = (s.length - 1) * p, lo = Math.floor(i), hi = Math.ceil(i);
  return s[lo] + (s[hi] - s[lo]) * (i - lo);
}

export function fmtSec(v: number | null | undefined, digits?: number): string {
  if (v == null || !Number.isFinite(v)) return "—";
  const d = digits ?? (v >= 10 ? 0 : 1);
  return `${v.toFixed(d)} s`;
}

export function fmtClock(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, "0")}`;
}

/** Map assistant transcript turns to their reply metrics: same item text first
 *  (nearest in time), then a tight time-only fallback for turns left over. */
export function matchRepliesToTurns(turns: { id: string; role: string; text: string; ts: string }[], replies: Reply[]): Map<string, Reply> {
  const out = new Map<string, Reply>();
  const norm = (s: string) => s.replace(/\s+/g, " ").trim().slice(0, 80).toLowerCase();
  const used = new Set<number>();
  const assistant = turns.filter((t) => t.role === "assistant").map((t) => ({ t, sec: new Date(t.ts).getTime() / 1000 }));
  const nearest = (sec: number, pool: Reply[], within: number) =>
    pool.filter((r) => !used.has(r.n) && Math.abs(r.at - sec) <= within)
        .sort((a, b) => Math.abs(a.at - sec) - Math.abs(b.at - sec))[0];
  for (const { t, sec } of assistant) {
    const key = norm(t.text);
    const r = key ? nearest(sec, replies.filter((x) => norm(x.text) === key), 120) : undefined;
    if (r) { used.add(r.n); out.set(t.id, r); }
  }
  for (const { t, sec } of assistant) {
    if (out.has(t.id)) continue;
    const r = nearest(sec, replies, 3);
    if (r) { used.add(r.n); out.set(t.id, r); }
  }
  return out;
}
