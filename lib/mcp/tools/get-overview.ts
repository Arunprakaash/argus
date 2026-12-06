import * as z from "zod/v4";
import { getDashboardStats } from "../../data";
import { fmtUsd } from "../../cost";
import { mcpConfig } from "../config";
import { defineTool, READ_ONLY } from "../define";
import { PERMISSIONS } from "../permissions";
import { Period, Tz } from "../schemas";
import { round } from "../shape";

export default defineTool({
  name: "get_overview",
  title: "Volume, outcomes and cost",
  description:
    "Session counts by outcome (completed, abandoned, active, with issues), average length, and model, voice and speech-to-text usage " +
    "with estimated cost by model, for a period.",
  permission: PERMISSIONS.sessionsRead,
  annotations: READ_ONLY,
  input: z.strictObject({ period: Period.default(mcpConfig.defaultPeriod.stats), tz: Tz.optional() }),
  output: z.object({
    total: z.number().int(),
    completed: z.number().int(),
    abandoned: z.number().int(),
    active: z.number().int(),
    with_issues: z.number().int(),
    avg_duration_sec: z.number().nullable(),
    cost_usd: z.number(),
    llm: z.array(z.object({ model: z.string(), input_tokens: z.number(), output_tokens: z.number(), cost_usd: z.number() })),
    tts: z.array(z.object({ model: z.string(), chars: z.number(), cost_usd: z.number() })),
    stt: z.object({ minutes: z.number(), cost_usd: z.number() }),
  }),
  async run({ period, tz }) {
    const s = await getDashboardStats({ period, tz });
    return {
      summary: `${s.total} sessions: ${s.completed} completed, ${s.abandoned} abandoned, ${s.withIssues} with issues. Estimated cost ${fmtUsd(s.estimatedCostUsd)}.`,
      data: {
        total: s.total,
        completed: s.completed,
        abandoned: s.abandoned,
        active: s.active,
        with_issues: s.withIssues,
        avg_duration_sec: round(s.avgDurationSec, 0),
        cost_usd: round(s.estimatedCostUsd, 4)!,
        llm: s.llmByModel.map((m) => ({ model: m.model, input_tokens: m.inputTokens, output_tokens: m.outputTokens, cost_usd: round(m.costUsd, 4)! })),
        tts: s.ttsByModel.map((m) => ({ model: m.model, chars: m.chars, cost_usd: round(m.costUsd, 4)! })),
        stt: { minutes: round(s.sttStats.durationSec / 60, 1)!, cost_usd: round(s.sttStats.costUsd, 4)! },
      },
    };
  },
});
