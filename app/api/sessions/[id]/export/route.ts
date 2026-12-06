import { NextResponse } from "next/server";
import { callerForSession, isDenied } from "@/lib/api-auth";
import { PERMISSIONS } from "@/lib/permissions";
import { getSessionDetail } from "@/lib/data";
import { fmtDuration, fmtDate, titleCase } from "@/lib/format";
import { fmtUsd } from "@/lib/cost";
import { fmtClock, fmtSec, latencyLevel, MARKER_NAME, STAGES, type Reply } from "@/lib/response-time";
import { cap, toolLabel } from "@/lib/agent-profile";
import { replyStats, round } from "@/lib/mcp/shape";
import { noteText } from "@/lib/notes";
import * as XLSX from "xlsx";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const caller = await callerForSession(req, id, PERMISSIONS.transcriptsRead);
  if (isDenied(caller)) return caller;
  const data = await getSessionDetail(caller.workspaceId, id, { media: false });
  if (!data) return NextResponse.json({ error: "not found" }, { status: 404 });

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
  const LEVEL = { ok: "OK", slow: "Slow", very_slow: "Very slow" } as const;
  const missing: string[] = coverage?.missing ?? [];
  const fixedQ: string[] = s.fixed_questions ?? [];
  const hasCoverage = data.profile.coverage && fixedQ.length > 0;
  const hasJudge = hasCoverage && !!data.profile.judge;
  const Person = cap(data.profile.terms.person);

  const wb = XLSX.utils.book_new();

  // ── Sheet: Summary ────────────────────────────────────────────
  const summaryRows = [
    ["Field", "Value"],
    [Person, s.candidate_name ?? ""],
    ["Room", s.room_name],
    ["Agent", s.agent_name ?? ""],
    ["Interview Type", s.interview_type ?? ""],
    ["Status", s.status],
    ["Completion", completion?.cleanlyCompleted ? "Clean" : titleCase(s.completion_reason)],
    ["Completion Reason", s.completion_reason ?? ""],
    ["Started At", s.started_at ? fmtDate(s.started_at) : ""],
    ["Ended At", s.ended_at ? fmtDate(s.ended_at) : ""],
    ["Duration", s.duration_sec ? fmtDuration(s.duration_sec) : ""],
    ...(hasCoverage ? [["Questions Coverage", `${fixedQ.length - missing.length} / ${fixedQ.length} asked`]] : []),
    ["Issues Detected", issues?.findings?.length ?? 0],
    ["Flags", data.flags.length],
    ["Agent Replies", rt.replies],
    ["Median Response Time", replies.length ? fmtSec(rt.median_sec) : ""],
    ["P90 Response Time", replies.length ? fmtSec(rt.p90_sec) : ""],
    ["Slow Replies", replies.length ? `${rt.slow} (${rt.very_slow} very slow)` : ""],
    ["Session Cost", data.cost.totalUsd != null ? fmtUsd(data.cost.totalUsd) : ""],
    ...(hasJudge ? [["Judge Verdict", coverage?.agreesWithAgent === true ? "✓ Correct" : coverage?.agreesWithAgent === false ? "✗ Disagreed" : "—"]] : []),
    ["Session ID", s.id],
  ];
  const wsSummary = XLSX.utils.aoa_to_sheet(summaryRows);
  wsSummary["!cols"] = [{ wch: 22 }, { wch: 48 }];
  XLSX.utils.book_append_sheet(wb, wsSummary, "Summary");

  // ── Sheet: Questions ──────────────────────────────────────────
  if (fixedQ.length) {
    const qRows = [["#", "Status", "Question"]];
    fixedQ.forEach((q, i) => {
      qRows.push([(i + 1) as any, missing.includes(q) ? "Missing" : "Asked", q]);
    });
    const wsQ = XLSX.utils.aoa_to_sheet(qRows);
    wsQ["!cols"] = [{ wch: 4 }, { wch: 10 }, { wch: 80 }];
    XLSX.utils.book_append_sheet(wb, wsQ, "Questions");
  }

  // ── Sheet: Issues ─────────────────────────────────────────────
  if (issues?.findings?.length) {
    const iRows = [["#", "Severity", "Category", "Evidence"]];
    issues.findings.forEach((f: any, i: number) => {
      iRows.push([(i + 1) as any, f.severity, f.category, f.evidence]);
    });
    const wsI = XLSX.utils.aoa_to_sheet(iRows);
    wsI["!cols"] = [{ wch: 4 }, { wch: 10 }, { wch: 22 }, { wch: 80 }];
    XLSX.utils.book_append_sheet(wb, wsI, "Issues");
  }

  // ── Sheet: Response times (one row per agent reply) ─────────────
  if (replies.length) {
    const rRows: (string | number)[][] = [["Reply", "At", "Total (s)", ...STAGES.map((st) => `${st.short} (s)`), "Level", "Tool Calls", `${Person} Said`, "Agent Said"]];
    for (const r of replies) {
      rRows.push([
        r.n, sinceStart(r.at), round(r.e2e) ?? "", ...STAGES.map((st) => round(r[st.key]) ?? ""),
        LEVEL[latencyLevel(r.e2e)], r.tools.map((n) => toolLabel(data.profile, n)).join(", "), r.userText, r.text,
      ]);
    }
    const wsR = XLSX.utils.aoa_to_sheet(rRows);
    wsR["!cols"] = [{ wch: 6 }, { wch: 7 }, { wch: 9 }, ...STAGES.map(() => ({ wch: 12 })), { wch: 10 }, { wch: 22 }, { wch: 50 }, { wch: 60 }];
    XLSX.utils.book_append_sheet(wb, wsR, "Response Times");
  }

  // ── Sheet: Flags ────────────────────────────────────────────────
  if (data.flags.length) {
    const fRows: (string | number)[][] = [["#", "Type", "At", "Time", "Details"]];
    data.flags.forEach((f: any, i: number) => {
      const details = f.data && Object.keys(f.data).length ? JSON.stringify(f.data) : "";
      fRows.push([i + 1, titleCase(f.type), f.ts ? sinceStart(new Date(f.ts).getTime() / 1000) : "", fmtDate(f.ts), details]);
    });
    const wsF = XLSX.utils.aoa_to_sheet(fRows);
    wsF["!cols"] = [{ wch: 4 }, { wch: 22 }, { wch: 7 }, { wch: 22 }, { wch: 80 }];
    XLSX.utils.book_append_sheet(wb, wsF, "Flags");
  }

  // ── Sheet: Timeline (tool calls, interruptions, flags, proctoring, room, close) ──
  if (activity?.markers.length) {
    const mRows: string[][] = [["At", "Event", "What", "Details"]];
    for (const m of activity.markers) mRows.push([sinceStart(m.at), MARKER_NAME[m.kind], m.label, m.detail ?? ""]);
    const wsM = XLSX.utils.aoa_to_sheet(mRows);
    wsM["!cols"] = [{ wch: 7 }, { wch: 16 }, { wch: 36 }, { wch: 80 }];
    XLSX.utils.book_append_sheet(wb, wsM, "Timeline");
  }

  // ── Sheet: Transcript ─────────────────────────────────────────
  const txRows = [["Turn", "Timestamp", "Role", "Speaker", "Message"]];
  data.transcript.forEach((t: any, i: number) => {
    const speaker = t.role === "assistant" ? (s.agent_name ?? "Agent") : (s.candidate_name ?? Person);
    const time = t.ts && s.started_at
      ? `${Math.round((new Date(t.ts).getTime() - new Date(s.started_at).getTime()) / 1000)}s`
      : t.ts ?? "";
    txRows.push([(i + 1) as any, time, t.role, speaker, t.text]);
  });
  const wsTx = XLSX.utils.aoa_to_sheet(txRows);
  wsTx["!cols"] = [{ wch: 5 }, { wch: 10 }, { wch: 10 }, { wch: 18 }, { wch: 100 }];
  XLSX.utils.book_append_sheet(wb, wsTx, "Transcript");

  // ── Sheet: Notes ──────────────────────────────────────────────
  if (data.threads.length) {
    // One row per note; replies carry their thread's number.
    const nRows: (string | number)[][] = [["Thread", "Author", "Created At", "Note", "Status"]];
    data.threads.forEach((t, i) => {
      nRows.push([i + 1, t.author.name, fmtDate(t.createdAt), noteText(t), t.resolved ? `Resolved by ${t.resolved.by}` : "Open"]);
      for (const r of t.replies) nRows.push([i + 1, r.author.name, fmtDate(r.createdAt), `↳ ${noteText(r)}`, ""]);
    });
    const wsN = XLSX.utils.aoa_to_sheet(nRows);
    wsN["!cols"] = [{ wch: 7 }, { wch: 18 }, { wch: 20 }, { wch: 80 }, { wch: 22 }];
    XLSX.utils.book_append_sheet(wb, wsN, "Notes");
  }

  // ── Sheet: Quality ──────────────────────────────────────────────
  if (quality && Object.keys(quality).length) {
    const qRows: string[][] = [["Field", "Value"]];
    for (const [k, v] of Object.entries(quality)) qRows.push([titleCase(k), typeof v === "object" ? JSON.stringify(v) : String(v)]);
    const wsQl = XLSX.utils.aoa_to_sheet(qRows);
    wsQl["!cols"] = [{ wch: 26 }, { wch: 80 }];
    XLSX.utils.book_append_sheet(wb, wsQl, "Quality");
  }

  const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });

  const filename = `${s.candidate_name ?? s.room_name}-${s.started_at?.slice(0, 10) ?? "session"}.xlsx`
    .replace(/[^a-z0-9\-_.]/gi, "_");

  return new NextResponse(buf, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}
