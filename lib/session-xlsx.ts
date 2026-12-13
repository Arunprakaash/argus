// The session's Excel download, laid out from the same SessionExport as the
// PDF report and the transcript text.

import * as XLSX from "xlsx";
import type { SessionExport } from "./session-export";

/** Summary sheet, one sheet per section, then the transcript. */
export function sessionWorkbook(x: SessionExport): Uint8Array<ArrayBuffer> {
  const wb = XLSX.utils.book_new();
  const add = (name: string, header: string[], rows: (string | number)[][], widths: number[]) => {
    const ws = XLSX.utils.aoa_to_sheet([header, ...rows]);
    ws["!cols"] = widths.map((wch) => ({ wch }));
    XLSX.utils.book_append_sheet(wb, ws, name);
  };
  add("Summary", ["Field", "Value"], x.summary, [22, 48]);
  for (const s of x.sections) add(s.title, s.columns.map((c) => c.label), s.rows, s.columns.map((c) => c.width));
  add("Transcript", ["Turn", "At", "Speaker", "Message"], x.transcript.map((l, i) => [i + 1, l.at, l.speaker, l.text]), [5, 7, 18, 100]);
  return new Uint8Array(XLSX.write(wb, { type: "array", bookType: "xlsx" }));
}
