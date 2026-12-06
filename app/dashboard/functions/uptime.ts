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
