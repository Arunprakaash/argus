import * as z from "zod/v4";
import { listFlags } from "../../data";
import { mcpConfig, sessionUrl } from "../config";
import { defineTool, READ_ONLY } from "../define";
import { PERMISSIONS } from "../../permissions";
import { Cursor, cursor, From, limitSchema, NextCursor, Period, To, Tz } from "../schemas";
import { candidateName, clip, epochSec, secondsFrom } from "../shape";

const page = mcpConfig.page.flags;

export default defineTool({
  name: "list_flags",
  title: "Flags across sessions",
  description:
    "Behavioural flags (e.g. profanity, out of context, prompt injection, postponement, proctoring) across sessions, newest first, " +
    "with counts by type for the period. Use it to spot patterns, then open a session with get_session.",
  permission: PERMISSIONS.sessionsRead,
  scope: "workspace",
  annotations: READ_ONLY,
  input: z.strictObject({
    type: z.string().trim().max(64).optional().describe("Only this flag type (see counts for the types in use)"),
    period: Period.default(mcpConfig.defaultPeriod.flags),
    from: From.optional(),
    to: To.optional(),
    tz: Tz.optional(),
    limit: limitSchema(page),
    cursor: Cursor.optional(),
  }),
  output: z.object({
    counts: z.array(z.object({ type: z.string(), count: z.number().int() })),
    total: z.number().int(),
    flags: z.array(
      z.object({
        session_id: z.string(),
        candidate: z.string().nullable(),
        type: z.string(),
        ts: z.string().nullable(),
        t: z.number().nullable().describe("Seconds from session start"),
        detail: z.string().optional().describe("Tool arguments; needs transcripts:read; may quote the person on the call"),
        url: z.string().describe("Opens the replay at the flag"),
      }),
    ),
    next_cursor: NextCursor,
  }),
  async run({ type, period, from, to, tz, limit, cursor: after }, { ws }) {
    const offset = cursor.decode(after);
    const withText = ws.permissions.includes(PERMISSIONS.transcriptsRead);
    const { flags, counts, total } = await listFlags(ws.id, { type, period, from, to, tz, limit, offset });
    return {
      summary: counts.length
        ? `Flags this period: ${counts.map((c) => `${c.type} ${c.count}`).join(", ")}.`
        : "No flags in this period.",
      data: {
        counts,
        total,
        flags: flags.map((f) => {
          const t = secondsFrom(epochSec(f.session_started_at), f.ts);
          return {
            session_id: f.session_id,
            candidate: candidateName(f.candidate_name),
            type: f.type,
            ts: f.ts,
            t,
            ...(withText && f.data && Object.keys(f.data).length ? { detail: clip(JSON.stringify(f.data)) } : {}),
            url: sessionUrl(ws.ref, f.session_id, { at: t }),
          };
        }),
        next_cursor: cursor.next(offset, limit, total),
      },
    };
  },
});
