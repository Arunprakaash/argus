import { describe, expect, it } from "vitest";
import { binSpeakers, flagName, markersOf, resultData, spansOf, turnAt, turnStart, type Summary, type Turn } from "./model";

const turn = (n: number, t: number | null, extra: Partial<Turn> = {}): Turn => ({ n, speaker: n % 2 ? "agent" : "candidate", t, text: `turn ${n}`, interrupted: false, ...extra });
const summary = (extra: Partial<Summary> = {}): Summary => ({
  id: "s1", candidate: "Ada", agent: null, interview_type: null, status: "completed", completion_reason: null, started_at: null, duration_sec: 60,
  questions: null, response_time: { replies: 0, median_sec: null, slow: 0 }, flags: [], notes: [], url: "https://argus.test/o/w/sessions/s1", ...extra,
});

describe("session player model", () => {
  const turns = [turn(1, 5), turn(2, 12), turn(3, 20, { reply_wait_sec: 4.2 })];

  it("a turn runs from the previous turn's time to its own", () => {
    expect(turnStart(turns, 0)).toBe(0);
    expect(turnStart(turns, 2)).toBe(12);
    expect(turnAt(turns, 0)).toBe(0);
    expect(turnAt(turns, 5)).toBe(1);
    expect(turnAt(turns, 15)).toBe(2);
    expect(turnAt(turns, 99)).toBe(2); // after the last turn: the last turn
  });

  it("pins flags and notes in time order, skipping ones without a time", () => {
    const s = summary({
      flags: [{ type: "closed_early", t: 30 }, { type: "talked_over", t: null }, { type: "out_of_context", t: 8 }],
      notes: [{ id: "n1", author: "Arun", note: "check this", t: 3, resolved: false }],
    });
    expect(markersOf(s)).toEqual([
      { t: 3, kind: "note", label: "Note by Arun", detail: "check this" },
      { t: 8, kind: "flag", label: "Out of context", detail: "" },
      { t: 30, kind: "flag", label: "Closed early", detail: "" },
    ]);
  });

  it("names flags by their issue label, else in sentence case", () => {
    expect(flagName("talked_over")).toBe("Talked over");
    expect(flagName("camera_off")).toBe("Camera off");
  });

  it("splits the call into who spoke when, with a reply's wait as silence", () => {
    // agent 0–5, candidate 5–12, then the agent waits 4.2 s and speaks until 20
    expect(spansOf(turns)).toEqual([
      { from: 0, to: 5, speaker: "agent" },
      { from: 5, to: 12, speaker: "candidate" },
      { from: 12, to: 16.2, speaker: null },
      { from: 16.2, to: 20, speaker: "agent" },
    ]);
    expect(binSpeakers(spansOf(turns), 20, 5)).toEqual(["agent", "candidate", "candidate", null, "agent"]);
  });

  it("reads a result's data from structuredContent, else from the JSON line Argus puts after the summary", () => {
    expect(resultData({ structuredContent: { a: 1 }, content: [] })).toEqual({ a: 1 });
    expect(resultData({ content: [{ type: "text", text: 'Turns 1–2 of 2.\nMore context.\n\n{"turns":[],"next_cursor":null}' }] })).toEqual({ turns: [], next_cursor: null });
    expect(resultData({ content: [{ type: "text", text: "This session has no recording." }] })).toBeUndefined();
    expect(resultData({ content: [] })).toBeUndefined();
    // Claude Code puts resource links as text blocks ahead of the summary.
    expect(resultData({
      content: [
        { type: "text", text: "[Resource link: Session summary] argus://sessions/s1" },
        { type: "text", text: 'Ada: completed.\n\n{"id":"s1"}' },
      ],
    })).toEqual({ id: "s1" });
  });
});
