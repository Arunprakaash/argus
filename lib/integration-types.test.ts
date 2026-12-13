import { describe, expect, it } from "vitest";
import { PRESETS } from "./agent-profile";
import { notifyEventsFor, parseSlackSettings } from "./integration-types";

const keys = (p: Parameters<typeof notifyEventsFor>[0]) => notifyEventsFor(p).map((e) => e.key);

describe("notifyEventsFor", () => {
  it("offers every event to an agent with a completion tool and coverage", () => {
    expect(keys(PRESETS.sia)).toEqual(["missed_questions", "closed_early", "abandoned", "proctoring"]);
  });

  it("hides events the agent can't raise", () => {
    expect(keys({ coverage: false, completion: null })).toEqual(["abandoned", "proctoring"]);
    expect(keys({ coverage: true, completion: null })).toEqual(["missed_questions", "abandoned", "proctoring"]);
  });
});

describe("notify_on parsing", () => {
  it("fills new events with defaults and drops retired ones", () => {
    const s = parseSlackSettings({ enabled: true, webhook_url: "x", notify_on: { issues: true, judge_disagree: false, abandoned: false } });
    expect(s.notify_on).toEqual({ missed_questions: true, closed_early: false, abandoned: false, proctoring: true });
  });
});
