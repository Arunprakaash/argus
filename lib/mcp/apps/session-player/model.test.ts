import { describe, expect, it } from "vitest";
import { markersOf, resultData, turnAt, turnStart, type Summary, type Turn } from "./model";

const turn = (n: number, t: number | null, extra: Partial<Turn> = {}): Turn => ({ n, speaker: n % 2 ? "agent" : "candidate", t, text: `turn ${n}`, interrupted: false, ...extra });
const summary = (extra: Partial<Summary> = {}): Summary => ({
  id: "s1", candidate: "Ada", status: "completed", completion_reason: null, duration_sec: 60, flags: [], notes: [], url: "https://argus.test/o/w/sessions/s1", ...extra,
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

  it("puts flags, notes and slow replies on the timeline in time order, skipping ones without a time", () => {
    const s = summary({
      flags: [{ type: "closed_early", t: 30 }, { type: "talked_over", t: null }],
      notes: [{ id: "n1", author: "Arun", note: "check this", t: 3, resolved: false }],
    });
    expect(markersOf(s, turns)).toEqual([
      { t: 3, kind: "note", label: "Note by Arun: check this" },
      { t: 12, kind: "slow", label: "Slow reply: 4.2s" },
      { t: 30, kind: "flag", label: "Closed Early" },
    ]);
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
