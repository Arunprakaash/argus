import { describe, expect, it } from "vitest";
import { PRESETS } from "./agent-profile";
import { ANY_ISSUE, issueCounts, issuesFor, parseIssueFilter } from "./issues";

describe("issueCounts", () => {
  it("counts each flag kind and the missed questions of a completed session", () => {
    expect(issueCounts({ status: "completed", flagTypes: ["talked_over", "talked_over", "closed_early", "out_of_context"], missing: 2 }))
      .toEqual({ missed_questions: 2, closed_early: 1, talked_over: 2, other_flags: 1 });
  });
  it("doesn't count missed questions on a session that didn't complete", () => {
    expect(issueCounts({ status: "abandoned", flagTypes: [], missing: 3 }).missed_questions).toBe(0);
  });
});

describe("parseIssueFilter", () => {
  it("accepts the known issues and any", () => {
    expect(parseIssueFilter("talked_over")).toBe("talked_over");
    expect(parseIssueFilter(ANY_ISSUE)).toBe(ANY_ISSUE);
  });
  it("ignores anything else", () => {
    expect(parseIssueFilter("issues")).toBeUndefined();
    expect(parseIssueFilter(null)).toBeUndefined();
  });
});

describe("issuesFor", () => {
  it("offers only what the agent can produce", () => {
    expect(issuesFor(PRESETS.sia).map((i) => i.key)).toEqual(["missed_questions", "closed_early", "talked_over", "other_flags"]);
    expect(issuesFor({ coverage: false, completion: null }).map((i) => i.key)).toEqual(["talked_over", "other_flags"]);
  });
});
