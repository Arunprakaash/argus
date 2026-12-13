import * as z from "zod/v4";
import { getDashboardStats } from "../../data";
import { fmtUsd } from "../../cost";
import { mcpConfig } from "../config";
import { defineTool, READ_ONLY } from "../define";
import { PERMISSIONS } from "../../permissions";
import { From, Period, To, Tz } from "../schemas";
import { round } from "../shape";

export default defineTool({
  name: "get_overview",
  title: "Volume, outcomes and cost",
  description:
    "Session counts by outcome (completed, abandoned, active, completed with missed questions), average length, and each model's usage " +
    "with its cost at LiveKit's published prices for the configured plan, for a period. A model with no published price has cost_usd null " +
    "and is left out of the total.",
  permission: PERMISSIONS.sessionsRead,
  scope: "workspace",
  annotations: READ_ONLY,
  input: z.strictObject({ period: Period.default(mcpConfig.defaultPeriod.stats), from: From.optional(), to: To.optional(), tz: Tz.optional() }),
  output: z.object({
    total: z.number().int(),
    completed: z.number().int(),
    abandoned: z.number().int(),
    active: z.number().int(),
    missed_questions: z.number().int().describe("Completed sessions where the coverage re-check found fixed questions never asked"),
    avg_duration_sec: z.number().nullable(),
    cost_usd: z.number().nullable().describe("Total at LiveKit's published prices; null when prices or the plan are unavailable"),
    plan: z.string().nullable().describe("LiveKit plan the prices are for"),
    cost_note: z.string().nullable(),
    models: z.array(z.object({
      type: z.string(),
      model: z.string(),
      priced_as: z.string().nullable().describe("LiveKit price-list model the rates came from"),
      cost_usd: z.number().nullable(),
      input_tokens: z.number(),
      cached_input_tokens: z.number(),
      output_tokens: z.number(),
      characters: z.number(),
      audio_minutes: z.number(),
    })),
  }),
  async run({ period, from, to, tz }, { ws }) {
    const s = await getDashboardStats(ws.id, { period, from, to, tz });
    const { cost } = s;
    const costText = cost.totalUsd != null
      ? `Cost ${fmtUsd(cost.totalUsd)} at LiveKit ${cost.plan?.name} prices${cost.unpriced.length ? ` (excludes ${cost.unpriced.join(", ")}: no published price)` : ""}.`
      : cost.problem ?? "";
    return {
      summary: `${s.total} sessions: ${s.completed} completed, ${s.abandoned} abandoned, ${s.missedQuestions} completed with missed questions. ${costText}`.trim(),
      data: {
        total: s.total,
        completed: s.completed,
        abandoned: s.abandoned,
        active: s.active,
        missed_questions: s.missedQuestions,
        avg_duration_sec: round(s.avgDurationSec, 0),
        cost_usd: round(cost.totalUsd, 4),
        plan: cost.plan?.id ?? null,
        cost_note: cost.problem,
        models: cost.lines.map((l) => ({
          type: l.type,
          model: l.model,
          priced_as: l.pricedAs,
          cost_usd: round(l.costUsd, 4),
          input_tokens: l.inputTokens,
          cached_input_tokens: l.cachedTokens,
          output_tokens: l.outputTokens,
          characters: l.characters,
          audio_minutes: round(l.audioSec / 60, 2)!,
        })),
      },
    };
  },
});
