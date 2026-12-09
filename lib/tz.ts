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

export const PERIOD_LABELS: Record<Period, string> = { today: "Today", "7d": "7 days", "30d": "30 days", all: "All time" };

export const isPeriod = (v: string | null | undefined): v is Period => (PERIODS as readonly string[]).includes(v ?? "");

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

// ── Time windows ─────────────────────────────────────────────────────────────
// Every date filter (dashboard, analytics, MCP) resolves to one window:
// explicit bounds win over the period, and either side may be open.

/** A filter's time selection: a period, or absolute ISO bounds (`from` overrides `period`; `to` is inclusive). */
export type WindowFilter = { period?: string; from?: string; to?: string };
export type TimeWindow = { from: Date | null; to: Date | null };

export function resolveWindow(f: WindowFilter, tz: string, now: Date = new Date()): TimeWindow {
  return {
    from: f.from ? new Date(f.from) : periodStart(f.period, tz, now),
    to: f.to ? new Date(f.to) : null,
  };
}

const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A calendar day as YYYY-MM-DD that actually exists (rejects 2026-02-30). */
export function isDay(v: string | null | undefined): v is string {
  const m = v ? DAY_RE.exec(v) : null;
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}

/** Calendar day `n` days after `day` (both YYYY-MM-DD). */
export const addDays = (day: string, n: number) => {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};

/** UTC instant of local midnight (in `tz`) starting calendar day `day` (YYYY-MM-DD). */
export function dayStartInTz(day: string, tz: string): Date {
  const [y, m, d] = day.split("-").map(Number);
  const midnightWall = Date.UTC(y, m - 1, d);
  const guess = midnightWall - tzOffsetMs(new Date(midnightWall), tz);
  // The offset at that local midnight can differ from the guess (DST, far-from-UTC zones).
  return new Date(midnightWall - tzOffsetMs(new Date(guess), tz));
}

/** The dashboard's date filter as URL params: a preset period, or custom local days (YYYY-MM-DD, both inclusive). */
export type RangeParams = { period?: string; from?: string; to?: string };

/** Valid custom days from the params, in order; null when the filter is a preset period. */
export function customDays(p: RangeParams): { from?: string; to?: string } | null {
  let from = isDay(p.from) ? p.from : undefined;
  let to = isDay(p.to) ? p.to : undefined;
  if (!from && !to) return null;
  if (from && to && from > to) [from, to] = [to, from];
  return { from, to };
}

/** URL params → the window filter the data layer takes. Custom days cover whole local days in `tz`. */
export function rangeFilter(p: RangeParams, tz: string, fallback: Period): WindowFilter {
  const days = customDays(p);
  if (!days) return { period: isPeriod(p.period) ? p.period : fallback };
  return {
    from: days.from ? dayStartInTz(days.from, tz).toISOString() : undefined,
    to: days.to ? new Date(dayStartInTz(addDays(days.to, 1), tz).getTime() - 1).toISOString() : undefined,
  };
}

/** Query string that carries the same date filter to another page. */
export function rangeQuery(p: RangeParams): string {
  const days = customDays(p);
  const q = new URLSearchParams();
  if (days) {
    if (days.from) q.set("from", days.from);
    if (days.to) q.set("to", days.to);
  } else if (isPeriod(p.period)) {
    q.set("period", p.period);
  }
  return q.toString();
}

/** "Nov 3 – Nov 15, 2026" for custom days; open ends read "Since …" / "Until …". */
export function fmtDays(days: { from?: string; to?: string }): string {
  const fmt = (day: string, year: boolean) =>
    new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric", ...(year ? { year: "numeric" } : {}) });
  const { from, to } = days;
  if (from && to) return from === to ? fmt(from, true) : `${fmt(from, from.slice(0, 4) !== to.slice(0, 4))} – ${fmt(to, true)}`;
  return from ? `Since ${fmt(from, true)}` : `Until ${fmt(to!, true)}`;
}
