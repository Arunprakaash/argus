import * as z from "zod/v4";
import { PERIODS } from "../tz";
import { SESSION_STATUSES } from "../data";
import { STAGES, type StageKey } from "../response-time";
import { ToolError } from "./errors";

// Shared argument and result pieces, so each concept is defined once.

export const SessionId = z.uuid().describe("Argus session id (UUID), e.g. from search_sessions");
export const Tz = z.string().min(1).max(64).describe("IANA timezone for day boundaries, e.g. Asia/Kolkata. Defaults to UTC.");
export const Period = z.enum(PERIODS).describe("Time window: today, the last 7 or 30 days, or all time");
/** Absolute bounds; either overrides the matching side of period. */
export const From = z.iso.datetime({ offset: true }).describe("Only from this time on (overrides period), e.g. 2026-11-01T00:00:00+05:30");
export const To = z.iso.datetime({ offset: true }).describe("Only up to and including this time");
export const Status = z.enum(SESSION_STATUSES);
export const Cursor = z.string().max(200).describe("Opaque cursor from a previous next_cursor");

export const limitSchema = (page: { default: number; max: number }) =>
  z.number().int().min(1).max(page.max).default(page.default).describe(`Items per page (1–${page.max}, default ${page.default})`);

/** Seconds per latency stage, keys and descriptions from STAGES. */
export const stageSecondsShape = Object.fromEntries(
  STAGES.map((s) => [s.key, z.number().describe(`${s.label}, seconds`)]),
) as Record<StageKey, z.ZodNumber>;
export const StageSeconds = z.object(stageSecondsShape);

export const NextCursor = z.string().nullable().describe("Pass as cursor to get the next page; null at the end");

/** Cursors are opaque to clients (spec: pagination); here they wrap an offset. */
export const cursor = {
  encode: (offset: number) => Buffer.from(JSON.stringify({ o: offset })).toString("base64url"),
  decode(value: string | undefined): number {
    if (!value) return 0;
    try {
      const o = JSON.parse(Buffer.from(value, "base64url").toString()).o;
      if (Number.isInteger(o) && o >= 0) return o;
    } catch {
      /* fall through */
    }
    throw new ToolError("That cursor isn't valid. Start again without a cursor.");
  },
  next: (offset: number, pageSize: number, total: number) => (offset + pageSize < total ? cursor.encode(offset + pageSize) : null),
};
