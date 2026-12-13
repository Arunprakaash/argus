"use client";

import { LocalTime } from "@/components/timezone";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { statusBadgeClass, fmtDuration, titleCase } from "@/lib/format";
import type { SessionRow } from "@/lib/data";
import { useWorkspace } from "./workspace-context";
import { useAgentProfile, useTerms } from "./agent-profile-context";
import { issuesFor, type IssueCounts } from "@/lib/issues";


export default function SessionsTable({ sessions }: { sessions: SessionRow[] }) {
  const router = useRouter();
  const { Person } = useTerms();
  const issues = issuesFor(useAgentProfile());
  const ws = useWorkspace();
  const sessionHref = (id: string) => `${ws.path}/sessions/${id}`;
  const [focused, setFocused] = useState(-1);
  const rowRefs = useRef<(HTMLTableRowElement | null)[]>([]);

  useEffect(() => { setFocused(-1); }, [sessions]);

  useEffect(() => {
    function handler(e: KeyboardEvent) {
      const tag = (e.target as HTMLElement).tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (e.key === "j" || e.key === "ArrowDown") {
        e.preventDefault();
        setFocused((i) => { const n = Math.min(i + 1, sessions.length - 1); rowRefs.current[n]?.scrollIntoView({ block: "nearest" }); return n; });
      } else if (e.key === "k" || e.key === "ArrowUp") {
        e.preventDefault();
        setFocused((i) => { const n = Math.max(i - 1, 0); rowRefs.current[n]?.scrollIntoView({ block: "nearest" }); return n; });
      } else if (e.key === "Enter" && focused >= 0 && sessions[focused]) {
        router.push(sessionHref(sessions[focused].id));
      }
    }
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [focused, sessions, router]);


  return (
    <div>
      <div className="table-wrap">
        <table className="sessions-table">
          <thead>
            <tr>
              <th>{Person}</th>
              <th>Status</th>
              <th>Completion</th>
              <th>Issues</th>
              <th>Duration</th>
              <th className="col-notes">Notes</th>
              <th>Started</th>
              <th>Room</th>
            </tr>
          </thead>
          <tbody>
            {sessions.length === 0 && (
              <tr><td colSpan={8}><div className="empty">No sessions yet. They show up here once your agent sends its first call.</div></td></tr>
            )}
            {sessions.map((s, i) => (
              <tr
                key={s.id}
                ref={(el) => { rowRefs.current[i] = el; }}
                className={`clickable${focused === i ? " kb-focused" : ""}`}
                onClick={() => router.push(sessionHref(s.id))}
                onMouseEnter={() => router.prefetch(sessionHref(s.id))}
              >
                <td style={{ fontWeight: 600 }}>{s.candidate_name || "Unknown"}</td>
                <td>
                  <span className={`badge ${s.status === "active" ? "" : "dot "}${statusBadgeClass(s.status)}`}>
                    {s.status === "active" ? <span className="live-pulse" /> : null}
                    {s.status}
                  </span>
                </td>
                <td className="muted">{titleCase(s.completion_reason)}</td>
                <td><IssueChips issues={issues} counts={s.issues} /></td>
                <td>{fmtDuration(s.duration_sec)}</td>
                <td className="col-notes muted">
                  <span className="col-notes-inner">
                    {s.note_count > 0 ? (
                      <span
                        className="badge gray"
                        title={`${s.note_count} QA note${s.note_count !== 1 ? "s" : ""}`}
                      >
                        {s.note_count}
                      </span>
                    ) : "—"}
                  </span>
                </td>
                <td className="muted"><LocalTime iso={s.started_at || s.created_at} /></td>
                <td className="mono">{s.room_name}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

    </div>
  );
}

/** One chip per issue the session has, "×n" when it happened more than once. */
function IssueChips({ issues, counts }: { issues: ReturnType<typeof issuesFor>; counts: IssueCounts }) {
  const present = issues.filter((i) => counts[i.key] > 0);
  if (!present.length) return <span className="muted">—</span>;
  return (
    <span className="issue-chips">
      {present.map((i) => (
        <span key={i.key} className="badge" title={i.detail}>
          {i.short}{counts[i.key] > 1 ? ` ×${counts[i.key]}` : ""}
        </span>
      ))}
    </span>
  );
}
