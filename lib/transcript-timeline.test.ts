import { describe, expect, it } from "vitest";
import { notesByItem } from "@/components/note-moments";
import { activeKeyAtTime, anchorMs, itemStartSec, mergeTranscript } from "./transcript-timeline";

// A call that starts at 10:00:00; each turn's ts is when it ended.
const start = "2026-12-11T10:00:00.000Z";
const at = (sec: number) => new Date(Date.parse(start) + sec * 1000).toISOString();
const merged = mergeTranscript(
  [
    { id: "t1", role: "assistant", text: "Hi", ts: at(5) },
    { id: "t2", role: "user", text: "Hello", ts: at(12) },
    { id: "t3", role: "assistant", text: "Tell me about…", ts: at(30) },
  ],
  [{ ts: at(20), payload: { function_calls: [{ name: "lookup", arguments: {} }], function_call_outputs: ["ok"] } }],
);
const anchor = anchorMs(start, merged);

describe("transcript clock", () => {
  it("orders turns and tool calls by time", () => {
    expect(merged.map((m) => (m._kind === "turn" ? m.id : `tool:${m.name}`))).toEqual(["t1", "t2", "tool:lookup", "t3"]);
  });

  it("starts each item where the previous one ended", () => {
    expect([0, 1, 2, 3].map((i) => itemStartSec(merged, i, anchor))).toEqual([0, 5, 12, 20]);
  });

  it.each([
    [0, "t1"],
    [4.9, "t1"],
    [5, "t2"],
    [12, "tool-0"],
    [25, "t3"],
    [120, "t3"], // after the last item: the last item
  ])("at %ss the active item is %s", (sec, key) => {
    expect(activeKeyAtTime(merged, anchor, sec)).toBe(key);
  });

  it("uses the first item as the clock's zero when the start isn't known", () => {
    expect(anchorMs(null, merged)).toBe(Date.parse(at(5)));
  });
});

describe("notesByItem", () => {
  it("puts each note on the line that was being said at its time", () => {
    const notes = [
      { id: "n1", atSec: 2, author: "A", body: "" },
      { id: "n2", atSec: 7, author: "A", body: "" },
      { id: "n3", atSec: 8, author: "B", body: "" },
    ];
    const byItem = notesByItem(notes, (sec) => activeKeyAtTime(merged, anchor, sec));
    expect(Object.fromEntries(byItem)).toEqual({ t1: ["n1"], t2: ["n2", "n3"] });
  });

  it("skips notes with no line", () => {
    expect(notesByItem([{ id: "n1", atSec: 3, author: "A", body: "" }], () => null).size).toBe(0);
  });
});
