import { describe, expect, it } from "vitest";
import { bucketLabel, countsFromRpc, rate, rateOf, rollingRates, rollingWindow, totalCost, totalCounts, type TrendCounts, type TrendPoint } from "./trends";

const counts = (over: Partial<TrendCounts> = {}): TrendCounts => ({
  sessions: 0, completed: 0, abandoned: 0, ended: 0, clean: 0, completionChecked: 0,
  withIssues: 0, issuesChecked: 0, disagree: 0, judged: 0, flagged: 0, flags: 0, ...over,
});
const point = (d: string, over: Partial<TrendPoint> = {}): TrendPoint => ({
  d, avgDurationSec: null, costUsd: 0, ...counts(), ...over,
});

describe("rate", () => {
  it("is a share of the whole", () => expect(rate(1, 4)).toBe(0.25));
  it("is null, not zero, when nothing was measured", () => expect(rate(0, 0)).toBeNull());
});

describe("rateOf", () => {
  it("divides each rate by its own denominator", () => {
    const c = counts({ sessions: 10, completed: 6, ended: 8, withIssues: 1, issuesChecked: 5, disagree: 1, judged: 2 });
    expect(rateOf(c, "completion")).toBe(0.75); // live sessions aren't in `ended`
    expect(rateOf(c, "issues")).toBe(0.2);
    expect(rateOf(c, "disagree")).toBe(0.5);
  });
  it("leaves a gap where no session had the check", () => {
    expect(rateOf(counts({ sessions: 3 }), "disagree")).toBeNull();
  });
});

describe("rollingRates", () => {
  const days = [
    counts({ completed: 1, ended: 1 }),
    counts({ completed: 0, ended: 1 }),
    counts(),
    counts({ completed: 2, ended: 2 }),
  ];
  it("sums parts and wholes over the window, not averaging the rates", () => {
    expect(rollingRates(days, "completion", 3)).toEqual([1, 0.5, 0.5, 2 / 3]);
  });
  it("is each bucket's own rate with a window of 1", () => {
    expect(rollingRates(days, "completion", 1)).toEqual([1, 0, null, 1]);
  });
  it("is a gap until something was measured", () => {
    expect(rollingRates([counts(), counts({ disagree: 1, judged: 2 })], "disagree", 7)).toEqual([null, 0.5]);
  });
  it("rolls days but not weeks", () => {
    expect(rollingWindow("day")).toBeGreaterThan(1);
    expect(rollingWindow("week")).toBe(1);
  });
});

describe("totalCounts", () => {
  it("sums every count across buckets", () => {
    const t = totalCounts([counts({ sessions: 2, completed: 1, ended: 2, flags: 3 }), counts({ sessions: 1, completed: 1, ended: 1 })]);
    expect(t).toMatchObject({ sessions: 3, completed: 2, ended: 3, flags: 3 });
    expect(rateOf(t, "completion")).toBe(2 / 3);
  });
  it("is all zeros for no buckets", () => expect(totalCounts([]).sessions).toBe(0));
});

describe("totalCost", () => {
  it("adds up priced buckets", () => {
    expect(totalCost([point("2026-12-01", { sessions: 1, costUsd: 0.5 }), point("2026-12-02", { sessions: 2, costUsd: 0.25 })])).toBe(0.75);
  });
  it("is unknown when a bucket with sessions couldn't be priced", () => {
    expect(totalCost([point("2026-12-01", { sessions: 1, costUsd: 0.5 }), point("2026-12-02", { sessions: 1, costUsd: null })])).toBeNull();
  });
  it("ignores an unpriced bucket with no sessions", () => {
    expect(totalCost([point("2026-12-01", { sessions: 1, costUsd: 0.5 }), point("2026-12-02", { costUsd: null })])).toBe(0.5);
  });
});

describe("bucketLabel", () => {
  it("names a day by its date", () => expect(bucketLabel("2026-12-13", "day")).toMatch(/Dec\s+13/));
  it("names a week by its first day when long", () => expect(bucketLabel("2026-12-07", "week", true)).toMatch(/^Week of Dec\s+7$/));
  it("doesn't shift the date with the viewer's time zone", () => expect(bucketLabel("2026-01-01", "day")).toMatch(/Jan\s+1/));
});

describe("countsFromRpc", () => {
  it("reads Postgres counts, which may arrive as strings", () => {
    const c = countsFromRpc({
      d: "2026-12-13", sessions: "4", completed: 3, abandoned: "1", ended: 4, clean: 2, completion_checked: 4,
      with_issues: 1, issues_checked: 3, disagree: 0, judged: 2, flagged: 1, flags: "5", avg_duration_sec: null,
    });
    expect(c).toEqual(counts({
      sessions: 4, completed: 3, abandoned: 1, ended: 4, clean: 2, completionChecked: 4,
      withIssues: 1, issuesChecked: 3, judged: 2, flagged: 1, flags: 5,
    }));
  });
});
