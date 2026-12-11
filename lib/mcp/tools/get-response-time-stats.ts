import * as z from "zod/v4";
import { getResponseTimeStats } from "../../data";
import { fmtSec, SLOW_SEC } from "../../response-time";
import { mcpConfig, sessionUrl } from "../config";
import { defineTool, READ_ONLY } from "../define";
import { ToolError } from "../errors";
import { PERMISSIONS } from "../../permissions";
import { From, Period, StageSeconds, To, Tz } from "../schemas";
import { candidateName, round, stageSeconds } from "../shape";

const Breakdown = StageSeconds.nullable();

export default defineTool({
  name: "get_response_time_stats",
  title: "Response-time analytics",
  description:
    `How fast the agent replies over a period: median, slowest 10% and 1%, share of replies at ${SLOW_SEC}s or more, ` +
    "where the time goes (typical vs slowest replies), the daily trend and the slowest sessions. Same numbers as the Analytics page.",
  permission: PERMISSIONS.sessionsRead,
  scope: "workspace",
  annotations: READ_ONLY,
  input: z.strictObject({
    period: Period.default(mcpConfig.defaultPeriod.stats),
    from: From.optional(),
    to: To.optional(),
    tz: Tz.optional(),
    include_histogram: z.boolean().default(false).describe("Also return reply counts per time bucket"),
  }),
  output: z.object({
    replies: z.number().int(),
    sessions: z.number().int(),
    median_sec: z.number().nullable(),
    p90_sec: z.number().nullable(),
    p99_sec: z.number().nullable(),
    slow_share: z.number().nullable().describe(`Share of replies ≥ ${SLOW_SEC}s, 0–1`),
    breakdown: z.object({ typical: Breakdown, slow: Breakdown }),
    daily: z.array(z.object({ date: z.string(), replies: z.number().int(), median_sec: z.number(), p90_sec: z.number() })),
    slowest_sessions: z.array(
      z.object({ id: z.string(), candidate: z.string().nullable(), replies: z.number().int(), median_sec: z.number(), max_sec: z.number(), slow: z.number().int(), url: z.string() }),
    ),
    histogram: z.array(z.object({ bucket_sec: z.number(), count: z.number().int() })).optional(),
  }),
  async run({ period, from, to, tz, include_histogram }, { ws }) {
    const st = await getResponseTimeStats(ws.id, { period, from, to, tz });
    if (!st) throw new ToolError("Response-time stats aren't available right now. Try get_overview, or try again later.");
    return {
      summary: st.n
        ? `${st.n} replies: typical ${fmtSec(st.p50)}, slowest 10% ${fmtSec(st.p90)}, ${Math.round((st.over3 ?? 0) * 100)}% slow.`
        : "No replies measured in this period.",
      data: {
        replies: st.n,
        sessions: st.sessions,
        median_sec: round(st.p50),
        p90_sec: round(st.p90),
        p99_sec: round(st.p99),
        slow_share: round(st.over3, 3),
        breakdown: { typical: st.typical && stageSeconds(st.typical), slow: st.slow && stageSeconds(st.slow) },
        daily: st.daily.map((d) => ({ date: d.d, replies: d.n, median_sec: round(d.p50)!, p90_sec: round(d.p90)! })),
        slowest_sessions: st.worst.map((w) => ({
          id: w.id,
          candidate: candidateName(w.name),
          replies: w.n,
          median_sec: round(w.p50)!,
          max_sec: round(w.max)!,
          slow: w.slow,
          url: sessionUrl(ws.ref, w.id, { tab: "response-time" }),
        })),
        ...(include_histogram ? { histogram: st.hist.map((h) => ({ bucket_sec: h.b, count: h.n })) } : {}),
      },
    };
  },
});
