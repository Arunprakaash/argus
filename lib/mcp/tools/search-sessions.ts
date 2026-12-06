import * as z from "zod/v4";
import { listSessions } from "../../data";
import { mcpConfig, sessionUrl } from "../config";
import { defineTool, READ_ONLY } from "../define";
import { PERMISSIONS } from "../../permissions";
import { Cursor, cursor, limitSchema, NextCursor, Period, Status, Tz } from "../schemas";
import { candidateName, sessionResourceUri } from "../shape";

const page = mcpConfig.page.sessions;

export default defineTool({
  name: "search_sessions",
  title: "Search sessions",
  description:
    "Find sessions by the name of the person on the call or the room name, status, time window, or whether they have flags. " +
    "Newest first. Use a returned id with get_session, get_transcript or get_timeline.",
  permission: PERMISSIONS.sessionsRead,
  scope: "workspace",
  annotations: READ_ONLY,
  input: z.strictObject({
    query: z.string().trim().max(100).optional().describe("Part of the person's name or the room name"),
    status: Status.optional(),
    period: Period.default(mcpConfig.defaultPeriod.sessions),
    from: z.iso.datetime({ offset: true }).optional().describe("Only sessions created at or after this time (overrides period)"),
    to: z.iso.datetime({ offset: true }).optional().describe("Only sessions created at or before this time"),
    has_flags: z.boolean().optional().describe("Only sessions with at least one behavioural flag"),
    flag_type: z.string().trim().max(64).optional().describe("Only sessions with a flag of this type, e.g. profanity (see list_flags)"),
    limit: limitSchema(page),
    cursor: Cursor.optional(),
    tz: Tz.optional(),
  }),
  output: z.object({
    total: z.number().int(),
    sessions: z.array(
      z.object({
        id: z.string(),
        candidate: z.string().nullable(),
        status: z.string(),
        completion_reason: z.string().nullable(),
        interview_type: z.string().nullable(),
        started_at: z.string().nullable(),
        duration_sec: z.number().nullable(),
        flag_count: z.number().int(),
        note_count: z.number().int(),
        url: z.string(),
      }),
    ),
    next_cursor: NextCursor,
  }),
  async run(args, { ws }) {
    const offset = cursor.decode(args.cursor);
    const { sessions, total } = await listSessions(ws.id, {
      q: args.query,
      status: args.status,
      period: args.period,
      from: args.from,
      to: args.to,
      withFlags: args.has_flags,
      flagType: args.flag_type,
      tz: args.tz,
      offset,
      pageSize: args.limit,
    });
    return {
      summary: total
        ? `${total} session${total === 1 ? "" : "s"} match; showing ${offset + 1}–${offset + sessions.length}.`
        : "No sessions match. Try a wider period or fewer filters.",
      data: {
        total,
        sessions: sessions.map((s) => ({
          id: s.id,
          candidate: candidateName(s.candidate_name),
          status: s.status,
          completion_reason: s.completion_reason,
          interview_type: s.interview_type,
          started_at: s.started_at,
          duration_sec: s.duration_sec,
          flag_count: s.flag_count,
          note_count: s.note_count,
          url: sessionUrl(ws.ref, s.id),
        })),
        next_cursor: cursor.next(offset, args.limit, total),
      },
      links: sessions.slice(0, 5).map((s) => ({ uri: sessionResourceUri(s.id), name: candidateName(s.candidate_name) ?? s.id, mimeType: "application/json" })),
    };
  },
});
