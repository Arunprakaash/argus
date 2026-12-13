// Session outcomes over time (Analytics → Sessions). Postgres counts each
// bucket (public.session_trends); this turns the counts into the rates the
// charts draw. Client-safe: no database or pricing imports.

export type TrendBucket = "day" | "week";

/** One bucket's counts. Each rate has its own denominator: only sessions the check ran on. */
export type TrendCounts = {
  sessions: number;
  completed: number;
  abandoned: number;
  /** Completed or abandoned: the denominator for the completion rate (live sessions excluded). */
  ended: number;
  /** Ended cleanly, per the completion analysis. */
  clean: number;
  completionChecked: number;
  withIssues: number;
  issuesChecked: number;
  /** The coverage re-check disagreed with the agent's own judge. */
  disagree: number;
  /** Sessions where the re-check could compare with the agent's judge. */
  judged: number;
  flagged: number;
  flags: number;
};

export type TrendPoint = TrendCounts & {
  /** First day of the bucket, YYYY-MM-DD in the viewer's time zone. */
  d: string;
  avgDurationSec: number | null;
  /** Null when the LiveKit plan or price list is unavailable. */
  costUsd: number | null;
};

export type Trends = {
  bucket: TrendBucket;
  points: TrendPoint[];
  /** Why there's no cost (no plan chosen, price list unreachable). */
  costProblem: string | null;
};

/** A share in [0, 1], or null when nothing was measured (a gap, not a zero). */
export const rate = (part: number, whole: number): number | null => (whole > 0 ? part / whole : null);

/** The rates each chart and tile shows, with what they divide by. */
export const RATES = {
  completion: { label: "Completed", part: "completed", whole: "ended" },
  issues: { label: "With issues", part: "withIssues", whole: "issuesChecked" },
  disagree: { label: "Judge disagrees", part: "disagree", whole: "judged" },
} as const satisfies Record<string, { label: string; part: keyof TrendCounts; whole: keyof TrendCounts }>;

export type RateKey = keyof typeof RATES;

export const rateOf = (c: TrendCounts, key: RateKey): number | null => rate(c[RATES[key].part], c[RATES[key].whole]);

/** Daily rates are drawn over this many days, so a day with two calls doesn't swing 0% to 100%. */
export const ROLLING_DAYS = 7;

/** Buckets each rate point covers: a week stands on its own. */
export const rollingWindow = (bucket: TrendBucket) => (bucket === "day" ? ROLLING_DAYS : 1);

/** The rate over the `window` buckets ending at each point (the part and whole summed, not the rates averaged). */
export function rollingRates(points: TrendCounts[], key: RateKey, window: number): (number | null)[] {
  const { part, whole } = RATES[key];
  return points.map((_, i) => {
    let p = 0, w = 0;
    for (let k = Math.max(0, i - window + 1); k <= i; k++) { p += points[k][part]; w += points[k][whole]; }
    return rate(p, w);
  });
}

const COUNT_KEYS = [
  "sessions", "completed", "abandoned", "ended", "clean", "completionChecked",
  "withIssues", "issuesChecked", "disagree", "judged", "flagged", "flags",
] as const satisfies readonly (keyof TrendCounts)[];

/** The whole window's counts, summed from its buckets so the tiles agree with the charts. */
export function totalCounts(points: TrendCounts[]): TrendCounts {
  const out = Object.fromEntries(COUNT_KEYS.map((k) => [k, 0])) as TrendCounts;
  for (const p of points) for (const k of COUNT_KEYS) out[k] += p[k];
  return out;
}

/** Total cost, or null when any bucket with sessions couldn't be priced. */
export function totalCost(points: TrendPoint[]): number | null {
  let sum = 0;
  for (const p of points) {
    if (p.costUsd == null) {
      if (p.sessions > 0) return null;
      continue;
    }
    sum += p.costUsd;
  }
  return sum;
}

/** "Dec 13" for a day; "Week of Dec 7" for a week (long adds the weekday or year). */
export function bucketLabel(d: string, bucket: TrendBucket, long = false): string {
  const date = new Date(`${d}T00:00:00Z`);
  const day = date.toLocaleDateString(undefined, long && bucket === "day"
    ? { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }
    : { month: "short", day: "numeric", timeZone: "UTC" });
  return bucket === "week" && long ? `Week of ${day}` : day;
}

/** Row shape returned by public.session_trends (numbers may arrive as strings). */
export type TrendRpcPoint = {
  d: string;
  sessions: number | string; completed: number | string; abandoned: number | string; ended: number | string;
  clean: number | string; completion_checked: number | string;
  with_issues: number | string; issues_checked: number | string;
  disagree: number | string; judged: number | string;
  flagged: number | string; flags: number | string;
  avg_duration_sec: number | string | null;
};

const n = (v: number | string | null | undefined) => Number(v) || 0;

export function countsFromRpc(p: TrendRpcPoint): TrendCounts {
  return {
    sessions: n(p.sessions),
    completed: n(p.completed),
    abandoned: n(p.abandoned),
    ended: n(p.ended),
    clean: n(p.clean),
    completionChecked: n(p.completion_checked),
    withIssues: n(p.with_issues),
    issuesChecked: n(p.issues_checked),
    disagree: n(p.disagree),
    judged: n(p.judged),
    flagged: n(p.flagged),
    flags: n(p.flags),
  };
}
