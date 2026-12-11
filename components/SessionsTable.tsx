"use client";

import { LocalTime } from "@/components/timezone";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { statusBadgeClass, fmtDuration, titleCase } from "@/lib/format";
import type { SessionRow } from "@/lib/data";
import { PAGE_SIZE } from "@/lib/paging";
import { useWorkspace } from "./workspace-context";
import { useTerms } from "./agent-profile-context";


export default function SessionsTable({
  sessions,
  page,
  total,
  totalPages,
}: {
  sessions: SessionRow[];
  page: number;
  total: number;
  totalPages: number;
}) {
  const router = useRouter();
  const params = useSearchParams();
  const { Person } = useTerms();
  const ws = useWorkspace();
  const sessionHref = (id: string) => `${ws.path}/sessions/${id}`;
  const from = (page - 1) * PAGE_SIZE + 1;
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

  function pageHref(p: number) {
    const next = new URLSearchParams(params.toString());
    next.set("page", String(p));
    return `?${next.toString()}`;
  }
  const to = Math.min(page * PAGE_SIZE, total);

  return (
    <div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>{Person}</th>
              <th>Status</th>
              <th>Completion</th>
              <th>Duration</th>
              <th className="col-notes">Notes</th>
              <th>Started</th>
              <th>Room</th>
            </tr>
          </thead>
          <tbody>
            {sessions.length === 0 && (
              <tr><td colSpan={7}><div className="empty">No sessions yet. They show up here once your agent sends its first call.</div></td></tr>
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

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="pagination">
          <span className="pg-info">{from}–{to} of {total}</span>
          <div className="pg-btns">
            {page > 1
              ? <Link href={pageHref(page - 1)} className="btn">← Prev</Link>
              : <span className="btn" style={{ opacity: 0.35, cursor: "not-allowed" }}>← Prev</span>}
            <span className="pg-curr">{page} / {totalPages}</span>
            {page < totalPages
              ? <Link href={pageHref(page + 1)} className="btn">Next →</Link>
              : <span className="btn" style={{ opacity: 0.35, cursor: "not-allowed" }}>Next →</span>}
          </div>
        </div>
      )}
    </div>
  );
}
