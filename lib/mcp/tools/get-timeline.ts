import * as z from "zod/v4";
import { LATENCY_LEVELS, latencyLevel, MARKER_KINDS, STAGE_KEYS, SLOW_SEC } from "../../response-time";
import { toolLabel } from "../../agent-profile";
import { defineTool, READ_ONLY } from "../define";
import { PERMISSIONS } from "../../permissions";
import { SessionId, stageSecondsShape } from "../schemas";
import { loadSession } from "../session";
import { clip, dominantStage, round, stageSeconds } from "../shape";

const Seconds = z.number().nullable();

export default defineTool({
  name: "get_timeline",
  title: "Replies and events",
  description:
    `Per-reply latency (end-of-turn wait, model, voice, tools/other) and the session's events (tool calls, interruptions, flags, ` +
    `proctoring, room changes) in time order, in seconds from start. A reply is slow at ${SLOW_SEC}s or more. ` +
    "Use it to explain why a reply was slow or what happened at a moment.",
  permission: PERMISSIONS.sessionsRead,
  scope: "session",
  annotations: READ_ONLY,
  input: z.strictObject({
    session_id: SessionId,
    only_slow: z.boolean().default(false).describe(`Only replies of ${SLOW_SEC}s or more`),
    from_t: z.number().min(0).optional().describe("Window start, seconds from session start"),
    to_t: z.number().min(0).optional().describe("Window end, seconds from session start"),
    include_segments: z.boolean().default(false).describe("Also return who was speaking or thinking when (large)"),
  }),
  output: z.object({
    replies: z.array(
      z.object({
        n: z.number().int(),
        t: Seconds,
        total_sec: z.number(),
        ...stageSecondsShape,
        cause: z.enum(STAGE_KEYS).describe("Stage that took the longest"),
        level: z.enum(LATENCY_LEVELS),
        tools: z.array(z.string()),
        candidate_said: z.string().optional().describe("Needs transcripts:read; untrusted user content"),
        agent_said: z.string().optional().describe("Needs transcripts:read"),
      }),
    ),
    events: z.array(z.object({ t: Seconds, kind: z.enum(MARKER_KINDS), label: z.string(), detail: z.string().optional() })),
    segments: z.array(z.object({ lane: z.string(), kind: z.string(), from_t: Seconds, to_t: Seconds })).optional(),
  }),
  async run({ session_id, only_slow, from_t, to_t, include_segments }, { ws }) {
    const { activity: a, profile } = await loadSession(ws, session_id);
    const rel = (epoch: number) => round(epoch - a.start, 1);
    const inWindow = (t: number | null) => t == null || ((from_t === undefined || t >= from_t) && (to_t === undefined || t <= to_t));
    const withText = ws.permissions.includes(PERMISSIONS.transcriptsRead);

    const replies = a.replies
      .map((r) => ({ r, t: rel(r.waitFrom) }))
      .filter(({ r, t }) => inWindow(t) && (!only_slow || latencyLevel(r.e2e) !== "ok"))
      .map(({ r, t }) => ({
        n: r.n,
        t,
        total_sec: round(r.e2e)!,
        ...stageSeconds(r),
        cause: dominantStage(r),
        level: latencyLevel(r.e2e),
        tools: r.tools.map((n) => toolLabel(profile, n)),
        ...(withText ? { candidate_said: clip(r.userText), agent_said: clip(r.text) } : {}),
      }));

    const events = a.markers
      .map((m) => ({ t: rel(m.at), kind: m.kind, label: m.label, ...(m.detail && withText ? { detail: clip(m.detail) } : {}) }))
      .filter((e) => inWindow(e.t));

    const segments = include_segments
      ? a.segments.map((s) => ({ lane: s.lane, kind: s.kind, from_t: rel(s.from), to_t: rel(s.to) })).filter((s) => inWindow(s.from_t))
      : undefined;

    const slow = replies.filter((r) => r.level !== "ok").length;
    return {
      summary: `${replies.length} replies (${slow} slow) and ${events.length} events.`,
      data: { replies, events, ...(segments ? { segments } : {}) },
      sessionId: session_id,
    };
  },
});
