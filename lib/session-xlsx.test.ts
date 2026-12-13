import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { sessionWorkbook } from "./session-xlsx";
import type { SessionExport } from "./session-export";

const x: SessionExport = {
  title: "Ada Lovelace",
  subtitle: "Interview · Dec 11, 03:33 AM · 1m 40s · completed",
  filename: "ada-lovelace",
  summary: [["Candidate", "Ada Lovelace"], ["Turns", 4]],
  sections: [
    {
      title: "Flags",
      columns: [{ label: "At", width: 7 }, { label: "Flag", width: 30 }],
      rows: [["1:02", "Out of context"]],
      report: true,
    },
  ],
  transcript: [
    { at: "0:00", speaker: "Sia", text: "Hello" },
    { at: "0:03", speaker: "Ada Lovelace", text: "Hi" },
  ],
};

const read = (bytes: Uint8Array) => XLSX.read(bytes, { type: "array", cellStyles: true });
const rows = (wb: XLSX.WorkBook, sheet: string) => XLSX.utils.sheet_to_json(wb.Sheets[sheet], { header: 1 });

describe("sessionWorkbook", () => {
  const wb = read(sessionWorkbook(x));

  it("has the summary, each section, then the transcript", () => {
    expect(wb.SheetNames).toEqual(["Summary", "Flags", "Transcript"]);
  });

  it("writes headers and rows, keeping numbers as numbers", () => {
    expect(rows(wb, "Summary")).toEqual([["Field", "Value"], ["Candidate", "Ada Lovelace"], ["Turns", 4]]);
    expect(rows(wb, "Flags")).toEqual([["At", "Flag"], ["1:02", "Out of context"]]);
  });

  it("numbers the transcript turns", () => {
    expect(rows(wb, "Transcript")).toEqual([
      ["Turn", "At", "Speaker", "Message"],
      [1, "0:00", "Sia", "Hello"],
      [2, "0:03", "Ada Lovelace", "Hi"],
    ]);
  });

  it("sets column widths from the export", () => {
    expect(wb.Sheets["Flags"]["!cols"]?.map((c) => c.wch)).toEqual([7, 30]);
  });
});
