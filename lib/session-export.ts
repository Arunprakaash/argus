// One session, gathered once for every download format (Excel, PDF report,
// transcript text). Each format only lays out what is built here, so a new
// field shows up everywhere.

import type { getSessionDetail } from "./data";
import { fmtDuration, fmtDate, titleCase } from "./format";
import { fmtUsd } from "./cost";
import { fmtClock, fmtSec, latencyLevel, MARKER_NAME, STAGES, type Reply } from "./response-time";
import { cap, toolLabel } from "./agent-profile";
import { replyStats, round } from "./mcp/shape";
import { noteText } from "./notes";

export type SessionDetail = NonNullable<Awaited<ReturnType<typeof getSessionDetail>>>;

type Cell = string | number;
/** `width` is in characters: Excel's column width, and the PDF's share of the row. */
export type Column = { label: string; width: number; inReport?: boolean };
export type Section = {
  title: string;
  columns: Column[];
  rows: Cell[][];
  /** Part of the PDF report. Every section goes into Excel. */
  report: boolean;
};
export type Line = { at: string; speaker: string; text: string };

export type SessionExport = {
  title: string;
  /** "Interview · Dec 11, 03:33 AM · 21m 50s · completed" */
  subtitle: string;
  /** Safe file name without extension. */
  filename: string;
  /** Field / value pairs (the Summary sheet, the report's header block). */
  summary: [string, Cell][];
  sections: Section[];
  transcript: Line[];
};

const LEVEL = { ok: "OK", slow: "Slow", very_slow: "Very slow" } as const;

export function buildSessionExport(data: SessionDetail, tz: string): SessionExport {
  const s = data.session as any;
  const coverage = (data.analyses["coverage_recheck"] as any)?.verdict;
  const issues = (data.analyses["issue_detection"] as any)?.verdict;
  const completion = (data.analyses["completion"] as any)?.verdict;
  const quality = (data.analyses["quality"] as any)?.verdict as Record<string, unknown> | undefined;
  const activity = data.activity;
  const replies: Reply[] = activity?.replies ?? [];
  const rt = replyStats(replies);
  /** Seconds from the session start, as m:ss (activity times are epoch seconds). */
  const sinceStart = (epochSec: number) => (activity ? fmtClock(epochSec - activity.start) : "");
  const startMs = s.started_at ? new Date(s.started_at).getTime() : null;
  const clockAt = (iso?: string | null) => (iso && startMs != null ? fmtClock((new Date(iso).getTime() - startMs) / 1000) : "");
  const date = (iso?: string | null) => (iso ? fmtDate(iso, tz) : "");
  const missing: string[] = coverage?.missing ?? [];
  const fixedQ: string[] = s.fixed_questions ?? [];
  const hasCoverage = data.profile.coverage && fixedQ.length > 0;
  const hasJudge = hasCoverage && !!data.profile.judge;
  const Person = cap(data.profile.terms.person);
  const Conversation = cap(data.profile.terms.conversation);
  const agent = s.agent_name || "Agent";
  const person = s.candidate_name || Person;

  const summary: [string, Cell][] = [
    [Person, s.candidate_name ?? ""],
    ["Room", s.room_name],
    ["Agent", s.agent_name ?? ""],
    [`${Conversation} Type`, s.interview_type ?? ""],
    ["Status", s.status],
    ["Completion", completion?.cleanlyCompleted ? "Clean" : titleCase(s.completion_reason)],
    ["Completion Reason", s.completion_reason ?? ""],
    ["Started At", date(s.started_at)],
    ["Ended At", date(s.ended_at)],
    ["Duration", s.duration_sec ? fmtDuration(s.duration_sec) : ""],
    ...(hasCoverage ? [["Questions Coverage", `${fixedQ.length - missing.length} / ${fixedQ.length} asked`] as [string, Cell]] : []),
    ["Issues Detected", issues?.findings?.length ?? 0],
    ["Flags", data.flags.length],
    ["Agent Replies", rt.replies],
    ["Median Response Time", replies.length ? fmtSec(rt.median_sec) : ""],
    ["P90 Response Time", replies.length ? fmtSec(rt.p90_sec) : ""],
    ["Slow Replies", replies.length ? `${rt.slow} (${rt.very_slow} very slow)` : ""],
    ["Session Cost", data.cost.totalUsd != null ? fmtUsd(data.cost.totalUsd) : ""],
    ...(hasJudge ? [["Judge Verdict", coverage?.agreesWithAgent === true ? "Correct" : coverage?.agreesWithAgent === false ? "Disagreed" : "—"] as [string, Cell]] : []),
    ["Session ID", s.id],
  ];

  const sections: Section[] = [];

  if (fixedQ.length) {
    sections.push({
      title: "Questions",
      report: true,
      columns: [{ label: "#", width: 4 }, { label: "Status", width: 10 }, { label: "Question", width: 80 }],
      rows: fixedQ.map((q, i) => [i + 1, !coverage ? "Pending" : missing.includes(q) ? "Missing" : "Asked", q]),
    });
  }

  if (issues?.findings?.length) {
    sections.push({
      title: "Issues",
      report: true,
      columns: [{ label: "#", width: 4 }, { label: "Severity", width: 10 }, { label: "Category", width: 22 }, { label: "Evidence", width: 80 }],
      rows: issues.findings.map((f: any, i: number) => [i + 1, titleCase(f.severity), titleCase(f.category), f.evidence ?? ""]),
    });
  }

  if (data.flags.length) {
    sections.push({
      title: "Flags",
      report: true,
      columns: [{ label: "#", width: 4 }, { label: "Type", width: 22 }, { label: "At", width: 7 }, { label: "Time", width: 22 }, { label: "Details", width: 80, inReport: false }],
      rows: data.flags.map((f: any, i: number) => [
        i + 1, titleCase(f.type), f.ts ? sinceStart(new Date(f.ts).getTime() / 1000) : "", date(f.ts),
        f.data && Object.keys(f.data).length ? JSON.stringify(f.data) : "",
      ]),
    });
  }

  if (replies.length) {
    sections.push({
      title: "Response Times",
      report: false,
      columns: [
        { label: "Reply", width: 6 }, { label: "At", width: 7 }, { label: "Total (s)", width: 9 },
        ...STAGES.map((st) => ({ label: `${st.short} (s)`, width: 12 })),
        { label: "Level", width: 10 }, { label: "Tool Calls", width: 22 }, { label: `${Person} Said`, width: 50 }, { label: "Agent Said", width: 60 },
      ],
      rows: replies.map((r) => [
        r.n, sinceStart(r.at), round(r.e2e) ?? "", ...STAGES.map((st) => round(r[st.key]) ?? ""),
        LEVEL[latencyLevel(r.e2e)], r.tools.map((n) => toolLabel(data.profile, n)).join(", "), r.userText, r.text,
      ]),
    });
  }

  if (activity?.markers.length) {
    sections.push({
      title: "Timeline",
      report: false,
      columns: [{ label: "At", width: 7 }, { label: "Event", width: 16 }, { label: "What", width: 36 }, { label: "Details", width: 80 }],
      rows: activity.markers.map((m) => [sinceStart(m.at), MARKER_NAME[m.kind], m.label, m.detail ?? ""]),
    });
  }

  if (data.threads.length) {
    // One row per note; replies carry their thread's number.
    const rows: Cell[][] = [];
    data.threads.forEach((t, i) => {
      rows.push([i + 1, t.author.name, date(t.createdAt), noteText(t), t.resolved ? `Resolved by ${t.resolved.by}` : "Open"]);
      for (const r of t.replies) rows.push([i + 1, r.author.name, date(r.createdAt), `↳ ${noteText(r)}`, ""]);
    });
    sections.push({
      title: "Notes",
      report: true,
      columns: [{ label: "Thread", width: 7 }, { label: "Author", width: 18 }, { label: "Created At", width: 20 }, { label: "Note", width: 80 }, { label: "Status", width: 22 }],
      rows,
    });
  }

  if (quality && Object.keys(quality).length) {
    sections.push({
      title: "Quality",
      report: false,
      columns: [{ label: "Field", width: 26 }, { label: "Value", width: 80 }],
      rows: Object.entries(quality).map(([k, v]) => [titleCase(k), typeof v === "object" ? JSON.stringify(v) : String(v)]),
    });
  }

  const transcript: Line[] = data.transcript.map((t: any) => ({
    at: clockAt(t.ts),
    speaker: t.role === "assistant" ? agent : person,
    text: t.text ?? "",
  }));

  const subtitle = [Conversation, date(s.started_at), s.duration_sec ? fmtDuration(s.duration_sec) : "", s.status].filter(Boolean).join(" · ");
  const filename = `${s.candidate_name ?? s.room_name}-${s.started_at?.slice(0, 10) ?? "session"}`.replace(/[^a-z0-9\-_.]/gi, "_");

  return { title: s.candidate_name || `Unknown ${data.profile.terms.person}`, subtitle, filename, summary, sections, transcript };
}

/** Plain-text transcript: a short header, then `[m:ss] Speaker: text` per turn. */
export function transcriptText(x: SessionExport): string {
  const lines = x.transcript.map((l) => `${l.at ? `[${l.at}] ` : ""}${l.speaker}: ${l.text}`);
  return [x.title, x.subtitle, "", ...lines, ""].join("\n");
}
