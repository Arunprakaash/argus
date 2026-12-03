// Timezone helpers shared by server and client.
//
// The dashboard server runs in UTC (Vercel), but reviewers think in their own
// local day. The browser's IANA zone is stored in the `tz` cookie (see
// components/timezone.tsx) so the server can compute "today" and format dates
// exactly like the browser does — no off-by-a-day filters, no hydration flips.

export const TZ_COOKIE = "tz";

export function isValidTimeZone(tz: string | null | undefined): tz is string {
  if (!tz) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

// Offset (ms) of `tz` from UTC at instant `at`. Positive east of UTC.
function tzOffsetMs(at: Date, tz: string): number {
  const parts: Record<string, string> = {};
  for (const p of new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(at)) {
    parts[p.type] = p.value;
  }
  const wallAsUtc = Date.UTC(
    Number(parts.year), Number(parts.month) - 1, Number(parts.day),
    Number(parts.hour), Number(parts.minute), Number(parts.second),
  );
  return wallAsUtc - Math.floor(at.getTime() / 1000) * 1000;
}

/** UTC instant of local midnight (in `tz`) for the day containing `now`. */
export function startOfDayInTz(tz: string, now: Date = new Date()): Date {
  const offset = tzOffsetMs(now, tz);
  const wall = new Date(now.getTime() + offset);
  const midnightWall = Date.UTC(wall.getUTCFullYear(), wall.getUTCMonth(), wall.getUTCDate());
  let utc = midnightWall - offset;
  // DST: the offset at midnight can differ from the offset now.
  const offsetAtMidnight = tzOffsetMs(new Date(utc), tz);
  if (offsetAtMidnight !== offset) utc = midnightWall - offsetAtMidnight;
  return new Date(utc);
}

export const PERIODS = ["all", "today", "7d", "30d"] as const;
export type Period = (typeof PERIODS)[number];

/** Lower bound for a period filter, or null for all time. */
export function periodStart(period: string | undefined, tz: string, now: Date = new Date()): Date | null {
  switch (period) {
    case "today":
      return startOfDayInTz(tz, now);
    case "7d":
      return new Date(now.getTime() - 7 * 86_400_000);
    case "30d":
      return new Date(now.getTime() - 30 * 86_400_000);
    default:
      return null;
  }
}
