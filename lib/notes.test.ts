import { describe, expect, it } from "vitest";
import { NOTE_MAX, NOTE_QUOTE_MAX, parseNewNote } from "./notes";

const ok = (input: Record<string, unknown>) => {
  const r = parseNewNote(input);
  if (!r.ok) throw new Error(`expected ok, got: ${r.error}`);
  return r.value;
};
const error = (input: Record<string, unknown>) => {
  const r = parseNewNote(input);
  if (r.ok) throw new Error("expected an error");
  return r.error;
};

describe("parseNewNote", () => {
  it("accepts a new note about the whole call", () => {
    expect(ok({ note: "  Good answer  " })).toEqual({ note: "Good answer", threadId: null, atSec: null, quote: null });
  });

  it("accepts a new note at a moment, quoting the transcript", () => {
    expect(ok({ note: "Hesitated", atSec: 14.5, quote: "  um, I think  " })).toEqual({
      note: "Hesitated", threadId: null, atSec: 14.5, quote: "um, I think",
    });
  });

  it("accepts a reply", () => {
    expect(ok({ note: "Agreed", threadId: "t1" })).toMatchObject({ threadId: "t1", atSec: null, quote: null });
  });

  it("treats a null thread, time or quote as absent", () => {
    expect(ok({ note: "x", threadId: null, atSec: null, quote: null })).toEqual({ note: "x", threadId: null, atSec: null, quote: null });
  });

  it("drops a quote that is only spaces", () => {
    expect(ok({ note: "x", quote: "   " }).quote).toBeNull();
  });

  it("cuts a long quote to the limit", () => {
    expect(ok({ note: "x", quote: "a".repeat(NOTE_QUOTE_MAX + 50) }).quote).toHaveLength(NOTE_QUOTE_MAX);
  });

  it("rejects an empty or missing note", () => {
    expect(error({})).toBe("Write something first.");
    expect(error({ note: "   " })).toBe("Write something first.");
    expect(error({ note: 42 })).toBe("Write something first.");
  });

  it("rejects a note over the limit", () => {
    expect(error({ note: "a".repeat(NOTE_MAX + 1) })).toMatch(/under/);
  });

  it("rejects a thread id that isn't text", () => {
    expect(error({ note: "x", threadId: 5 })).toBe("Unknown thread.");
  });

  it.each([-1, Number.NaN, Number.POSITIVE_INFINITY, "12"])("rejects %s as a time", (atSec) => {
    expect(error({ note: "x", atSec })).toBe("That isn't a time in the call.");
  });

  it("rejects a quote that isn't text", () => {
    expect(error({ note: "x", quote: ["a"] })).toBe("That quote isn't text.");
  });

  it("only lets a new thread have a time or a quote", () => {
    expect(error({ note: "x", threadId: "t1", atSec: 3 })).toMatch(/new note/);
    expect(error({ note: "x", threadId: "t1", quote: "words" })).toMatch(/new note/);
  });
});
