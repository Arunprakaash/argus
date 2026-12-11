// Download formats for one session: shared by the export route and the Download menu.

export const EXPORT_FORMATS = {
  pdf: { label: "PDF report", hint: "Summary, questions, issues and transcript", mime: "application/pdf" },
  xlsx: { label: "Excel", hint: "Everything, one sheet per section", mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" },
  txt: { label: "Transcript", hint: "The conversation as plain text", mime: "text/plain; charset=utf-8" },
} as const;

export type ExportFormat = keyof typeof EXPORT_FORMATS;
export const isExportFormat = (v: string): v is ExportFormat => Object.hasOwn(EXPORT_FORMATS, v);

export const exportHref = (sessionId: string, format: ExportFormat) => `/api/sessions/${sessionId}/export?format=${format}`;
