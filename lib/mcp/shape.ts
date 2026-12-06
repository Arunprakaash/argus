import { latencyLevel, quantile, STAGES, STAGE_KEYS, SLOW_SEC, VERY_SLOW_SEC, type Reply, type StageKey } from "../response-time";
import { displayName } from "../format";
import { mcpConfig, sessionUrl } from "./config";

// Pure mappers from Argus rows to lean MCP results. No I/O here.

/** transcript_turns.role → who spoke. */
export const SPEAKER = { user: "candidate", assistant: "agent" } as const;
export type Speaker = (typeof SPEAKER)[keyof typeof SPEAKER];
export const speakerOf = (role: string): Speaker => SPEAKER[role as keyof typeof SPEAKER] ?? "agent";

export const round = (n: number | null | undefined, digits = 2) =>
  n == null || !Number.isFinite(n) ? null : Math.round(n * 10 ** digits) / 10 ** digits;

export const clip = (s: string | null | undefined, n: number = mcpConfig.snippetChars) =>
  !s ? "" : s.length > n ? `${s.slice(0, n - 1)}…` : s;

/** Seconds from a session start (epoch seconds) to an ISO timestamp. */
export const secondsFrom = (startSec: number | null | undefined, iso: string | null | undefined) =>
  startSec == null || !iso ? null : round(new Date(iso).getTime() / 1000 - startSec, 1);

export const epochSec = (iso: string | null | undefined) => (iso ? new Date(iso).getTime() / 1000 : null);

export const candidateName = (n: string | null | undefined) => displayName(n);

export const sessionRef = (wsRef: string, id: string, candidate: string | null | undefined) => ({
  id,
  candidate: candidateName(candidate),
  url: sessionUrl(wsRef, id),
});

export const sessionResourceUri = (id: string) => `argus://sessions/${id}`;
export const transcriptResourceUri = (id: string) => `argus://sessions/${id}/transcript`;

/** Stage seconds, rounded, from anything carrying the four stage fields. */
export const stageSeconds = (r: Record<StageKey, number>) =>
  Object.fromEntries(STAGE_KEYS.map((k) => [k, round(r[k]) ?? 0])) as Record<StageKey, number>;

/** The stage that took the most time in a reply. */
export function dominantStage(r: Pick<Reply, StageKey>): StageKey {
  return STAGES.reduce((best, s) => (r[s.key] > r[best] ? s.key : best), STAGES[0].key);
}

export function replyStats(replies: Reply[]) {
  const totals = replies.map((r) => r.e2e);
  const slowest = replies.reduce<Reply | null>((m, r) => (!m || r.e2e > m.e2e ? r : m), null);
  return {
    replies: replies.length,
    median_sec: round(quantile(totals, 0.5)),
    p90_sec: round(quantile(totals, 0.9)),
    slow: totals.filter((v) => latencyLevel(v) !== "ok").length,
    very_slow: totals.filter((v) => latencyLevel(v) === "very_slow").length,
    slowest: slowest ? { n: slowest.n, sec: round(slowest.e2e)!, cause: dominantStage(slowest) } : null,
  };
}

export const THRESHOLDS = { slow_sec: SLOW_SEC, very_slow_sec: VERY_SLOW_SEC };
