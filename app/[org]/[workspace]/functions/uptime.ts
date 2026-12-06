/** Day-level health shared by the server page and the client strip. */

export type DayRuns = { date: string; ok: number; failed: number };
export type DayLevel = "none" | "ok" | "warn" | "bad";

/** A day is "bad" when at least this share of its runs failed. */
const BAD_SHARE = 0.5;

export function dayLevel(d: { ok: number; failed: number }): DayLevel {
  const runs = d.ok + d.failed;
  if (!runs) return "none";
  if (!d.failed) return "ok";
  return d.failed / runs < BAD_SHARE ? "warn" : "bad";
}

export const LEVEL_TEXT: Record<DayLevel, string> = {
  ok: "All succeeded",
  warn: "Some failed",
  bad: "Mostly failed",
  none: "No runs",
};

/** Success share of runs; never rounds a rate with failures up to 100%. Null when nothing ran. */
export function successRate(days: { ok: number; failed: number }[]) {
  const ok = days.reduce((n, d) => n + d.ok, 0);
  const runs = days.reduce((n, d) => n + d.ok + d.failed, 0);
  return runs ? `${Math.floor((ok / runs) * 1000) / 10}%` : null;
}
