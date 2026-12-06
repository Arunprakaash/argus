"use client";

import { useMemo, useState } from "react";
import { useToolLabel, useTerms } from "./agent-profile-context";
import { STAGES, latencyLevel, quantile, fmtSec, fmtClock, SLOW_SEC, type Reply } from "@/lib/response-time";
import { useChartTip, InfoTip } from "./ChartTip";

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
  const toolLabel = useToolLabel();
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

export function StageLegend({ children }: { children?: React.ReactNode }) {
  return (
    <div className="rt-legend">
      {STAGES.map((s) => (
        <span key={s.key} title={s.label}><i className="rt-key" style={{ background: s.fill }} />{s.short}</span>
      ))}
      {children}
    </div>
  );
}

const LEVEL_LABEL = { ok: "", slow: "Slow", very_slow: "Very slow" } as const;

/** Axis step that gives 4–8 ticks for the longest reply. */
function tickStep(max: number) {
  return [1, 2, 5, 10].find((s) => max / s <= 8) ?? 10;
}

/** Stages share the bar by proportion; the wrapper sets the bar's length. */
function StackedBar({ r }: { r: Pick<Reply, "eot" | "llm" | "tts" | "other"> }) {
  return (
    <span className="rt-bar">
      {STAGES.map((s) => {
        const v = r[s.key];
        if (!(v > 0.005)) return null;
        return <span key={s.key} style={{ flex: `${v} 1 0`, background: s.fill }} />;
      })}
    </span>
  );
}

type Order = "time" | "slowest";

export default function ResponseTimePanel({ replies, start }: { replies: Reply[]; start?: number }) {
  const toolLabel = useToolLabel();
  const { person, Person } = useTerms();
  const tip = useChartTip();
  const [open, setOpen] = useState<number | null>(null);
  const [order, setOrder] = useState<Order>("time");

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

  const rows = useMemo(
    () => (order === "slowest" ? [...replies].sort((a, b) => b.e2e - a.e2e) : replies),
    [replies, order],
  );

  if (!replies.length) {
    return <div className="empty">No response-time data for this session. It needs the observer SDK’s per-turn metrics (LiveKit Agents 1.x).</div>;
  }

  // Scale always reaches past the slow line so it reads as a reference.
  const longest = Math.max(...replies.map((r) => r.e2e));
  const step = tickStep(Math.max(longest, SLOW_SEC));
  const max = Math.ceil(Math.max(longest, SLOW_SEC + step / 2) / step) * step;
  const ticks = Array.from({ length: max / step + 1 }, (_, i) => i * step);
  const pct = (sec: number) => `${(sec / max) * 100}%`;

  return (
    <div className="rt-panel">
      <div className="verdict-strip rt-strip">
        <div className="vtile"><div className="vt-l">Typical reply <InfoTip>Median time from the {person} finishing speaking to the agent replying. About {fmtSec(stats.waitAvg)} of each reply is the agent’s fixed pause to be sure the candidate has finished.</InfoTip></div><div className="vt-v">{fmtSec(stats.p50)}</div></div>
        <div className="vtile"><div className="vt-l">Slowest reply</div><div className="vt-v">{fmtSec(stats.max)}</div></div>
        <div className="vtile"><div className="vt-l">{SLOW_SEC} s or slower</div><div className="vt-v">{stats.slow} of {replies.length}</div></div>
        <div className="vtile"><div className="vt-l">Waited on a tool call</div><div className="vt-v">{stats.withTools} of {replies.length}</div></div>
      </div>

      <div className="card">
        <div className="card-h">
          <span>Every reply</span>
          <div className="pf-seg rt-order" role="group" aria-label="Order">
            <button type="button" className={order === "time" ? "on" : ""} aria-pressed={order === "time"} onClick={() => setOrder("time")}>In order</button>
            <button type="button" className={order === "slowest" ? "on" : ""} aria-pressed={order === "slowest"} onClick={() => setOrder("slowest")}>Slowest first</button>
          </div>
        </div>
        <div className="card-b">
          <StageLegend>
            <span className="rt-legend-slow"><i className="rt-key-line" />{SLOW_SEC} s = slow</span>
          </StageLegend>
          <div className="rt-wf">
            <div className="rt-wf-axis">
              <span />
              <div className="rt-wf-ticks">
                {ticks.map((t) => (
                  <span key={t} className={t === SLOW_SEC ? "slow" : ""} style={{ left: pct(t) }}>{t} s</span>
                ))}
              </div>
            </div>
            {rows.map((r) => {
              const isOpen = open === r.n;
              const lvl = latencyLevel(r.e2e);
              return (
                <div key={r.n} className={`rt-wf-item${isOpen ? " open" : ""}`}>
                  <button
                    type="button"
                    className="rt-wf-row"
                    aria-expanded={isOpen}
                    onClick={() => setOpen(isOpen ? null : r.n)}
                    onPointerMove={(ev) => tip.show(ev, {
                      title: `Reply #${r.n}${lvl === "ok" ? "" : ` · ${LEVEL_LABEL[lvl]}`}`,
                      rows: STAGES.map((s) => ({ label: s.short, value: fmtSec(r[s.key], 2), color: s.color })),
                      total: { label: "Total", value: fmtSec(r.e2e, 2) },
                      note: r.tools.length ? `Tool: ${r.tools.map(toolLabel).join(", ")}` : undefined,
                    })}
                    onPointerLeave={tip.hide}
                  >
                    <span className="rt-wf-n">
                      <b>#{r.n}</b>
                      {start != null && <span>{fmtClock(r.waitFrom - start)}</span>}
                    </span>
                    <span className="rt-wf-mid">
                      <span className="rt-wf-plot">
                        {ticks.slice(1).filter((t) => t !== SLOW_SEC).map((t) => <i key={t} style={{ left: pct(t) }} />)}
                        <i className="slow" style={{ left: pct(SLOW_SEC) }} />
                        <span className="rt-wf-bar" style={{ width: pct(r.e2e) }}><StackedBar r={r} /></span>
                        <span className={`rt-wf-t ${lvl}`} style={{ left: pct(r.e2e) }}>
                          <LatencyMark sec={r.e2e} />{fmtSec(r.e2e)}
                        </span>
                      </span>
                      <span className="rt-wf-txt">
                        {r.tools.length > 0 && <span className="rt-tool">{r.tools.map(toolLabel).join(", ")}</span>}
                        {r.text || "—"}
                      </span>
                    </span>
                  </button>
                  {isOpen && (
                    <div className="rt-wf-detail">
                      <div><span className="rt-who">{Person}</span>{r.userText ? `…${r.userText}` : "—"}</div>
                      <div><span className="rt-who">Agent</span>{r.text || "—"}</div>
                      <div className="rt-wf-nums">
                        {STAGES.map((s) => (
                          <span key={s.key}><i className="rt-key" style={{ background: s.fill }} />{s.short} <b>{fmtSec(r[s.key], 2)}</b></span>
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
