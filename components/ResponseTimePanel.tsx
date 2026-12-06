"use client";

import { useMemo, useState } from "react";
import { STAGES, latencyLevel, quantile, fmtSec, toolLabel, SLOW_SEC, type Reply } from "@/lib/response-time";
import { useChartTip } from "./ChartTip";

export function LatencyMark({ sec }: { sec: number }) {
  const lvl = latencyLevel(sec);
  if (lvl === "ok") return null;
  return (
    <span className={`rt-mark ${lvl}`} title={lvl === "very_slow" ? "Very slow" : "Slow"} aria-label={lvl === "very_slow" ? "Very slow" : "Slow"}>
      {lvl === "very_slow" ? "▲" : "●"}
    </span>
  );
}

/** Small chip for agent turns in the transcript. */
export function ResponseChip({ reply }: { reply: Reply }) {
  const lvl = latencyLevel(reply.e2e);
  const title = STAGES.map((s) => `${s.short} ${fmtSec(reply[s.key], 2)}`).join(" · ") + (reply.tools.length ? ` · tools: ${reply.tools.map(toolLabel).join(", ")}` : "");
  return (
    <span className={`rt-chip ${lvl}`} title={`Response time ${fmtSec(reply.e2e, 2)} — ${title}`}>
      <LatencyMark sec={reply.e2e} />
      {fmtSec(reply.e2e)}
      {lvl !== "ok" && <span className="rt-chip-l">{lvl === "very_slow" ? "very slow" : "slow"}</span>}
    </span>
  );
}

export function StageLegend() {
  return (
    <div className="rt-legend">
      {STAGES.map((s) => (
        <span key={s.key}><i className="rt-key" style={{ background: s.color }} />{s.label}</span>
      ))}
    </div>
  );
}

function StackedBar({ r, max, height = 12 }: { r: Pick<Reply, "eot" | "llm" | "tts" | "other">; max: number; height?: number }) {
  return (
    <div className="rt-bar" style={{ height }}>
      {STAGES.map((s) => {
        const v = r[s.key];
        if (!(v > 0.005)) return null;
        return <span key={s.key} style={{ width: `${(v / max) * 100}%`, background: s.color }} />;
      })}
    </div>
  );
}

export default function ResponseTimePanel({ replies }: { replies: Reply[] }) {
  const tip = useChartTip();
  const [open, setOpen] = useState<number | null>(null);

  const stats = useMemo(() => {
    const v = replies.map((r) => r.e2e);
    const slow = replies.filter((r) => r.e2e >= SLOW_SEC);
    const avg = (k: "eot" | "llm" | "tts" | "other", rs: Reply[]) => rs.reduce((a, r) => a + r[k], 0) / Math.max(1, rs.length);
    const withTools = replies.filter((r) => r.tools.length > 0);
    return {
      p50: quantile(v, 0.5),
      max: v.length ? Math.max(...v) : null,
      slow: slow.length,
      waitAvg: avg("eot", replies),
      withTools: withTools.length,
    };
  }, [replies]);

  if (!replies.length) {
    return <div className="empty">No response-time data for this session. It needs the observer SDK’s per-turn metrics (LiveKit Agents 1.x).</div>;
  }

  const max = Math.max(4, Math.ceil(Math.max(...replies.map((r) => r.e2e))));
  const ticks: number[] = [];
  const step = max > 12 ? 4 : 2;
  for (let t = 0; t <= max; t += step) ticks.push(t);

  return (
    <div className="rt-panel">
      <div className="verdict-strip rt-strip">
        <div className="vtile"><div className="vt-l">Typical reply</div><div className="vt-v">{fmtSec(stats.p50)}</div></div>
        <div className="vtile"><div className="vt-l">Slowest reply</div><div className="vt-v">{fmtSec(stats.max)}</div></div>
        <div className="vtile"><div className="vt-l">{SLOW_SEC} s or slower</div><div className="vt-v">{stats.slow} of {replies.length}</div></div>
        <div className="vtile"><div className="vt-l">Waited on a tool call</div><div className="vt-v">{stats.withTools} of {replies.length}</div></div>
      </div>

      {stats.waitAvg >= 1 && (
        <div className="rt-note">
          <b>{fmtSec(stats.waitAvg)} of each reply is the agent waiting</b> to be sure the candidate has finished. That
          is the agent’s endpointing setting (min/max delay), not the model. Shorter waits reply faster but risk cutting
          candidates off.
          {stats.withTools > 0 && <> {stats.withTools} {stats.withTools === 1 ? "reply" : "replies"} also waited on a tool call.</>}
        </div>
      )}

      <div className="card">
        <div className="card-h">
          <span>Every reply, step by step</span>
          <span className="muted" style={{ fontWeight: 400, fontSize: 12 }}>Hover for the breakdown · click to see what was said</span>
        </div>
        <div className="card-b">
          <StageLegend />
          <div className="rt-wf">
            <div className="rt-wf-axis">
              <span />
              <div className="rt-wf-ticks">
                {ticks.map((t) => (
                  <span key={t} style={{ left: `${(t / max) * 100}%` }}>{t} s</span>
                ))}
              </div>
              <span />
            </div>
            {replies.map((r) => {
              const isOpen = open === r.n;
              return (
                <div key={r.n} className={`rt-wf-item${isOpen ? " open" : ""}`}>
                  <button
                    type="button"
                    className="rt-wf-row"
                    aria-expanded={isOpen}
                    onClick={() => setOpen(isOpen ? null : r.n)}
                    onPointerMove={(ev) => tip.show(ev, {
                      title: `Reply #${r.n}${latencyLevel(r.e2e) === "ok" ? "" : latencyLevel(r.e2e) === "slow" ? " · Slow" : " · Very slow"}`,
                      rows: STAGES.map((s) => ({ label: s.short, value: fmtSec(r[s.key], 2), color: s.color })),
                      total: { label: "Total", value: fmtSec(r.e2e, 2) },
                      note: r.tools.length ? `Tool: ${r.tools.map(toolLabel).join(", ")}` : undefined,
                    })}
                    onPointerLeave={tip.hide}
                  >
                    <span className="rt-wf-n">#{r.n}</span>
                    <span className="rt-wf-mid">
                      <span className="rt-wf-grid">
                        {ticks.slice(1).map((t) => <i key={t} style={{ left: `${(t / max) * 100}%` }} />)}
                        <StackedBar r={r} max={max} />
                      </span>
                      <span className="rt-wf-txt">
                        {r.tools.length > 0 && <span className="rt-tool">{r.tools.map(toolLabel).join(", ")}</span>}
                        {r.text || "—"}
                      </span>
                    </span>
                    <span className="rt-wf-t"><LatencyMark sec={r.e2e} />{fmtSec(r.e2e)}</span>
                  </button>
                  {isOpen && (
                    <div className="rt-wf-detail">
                      <div><span className="rt-who">Candidate</span>{r.userText ? `…${r.userText}` : "—"}</div>
                      <div><span className="rt-who">Agent</span>{r.text || "—"}</div>
                      <div className="rt-wf-nums">
                        {STAGES.map((s) => (
                          <span key={s.key}><i className="rt-key" style={{ background: s.color }} />{s.short} <b>{fmtSec(r[s.key], 2)}</b></span>
                        ))}
                        {r.tools.length > 0 && <span>Tool: <b>{r.tools.map(toolLabel).join(", ")}</b></span>}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
      {tip.node}
    </div>
  );
}
