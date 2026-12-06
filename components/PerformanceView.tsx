"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { ResponseTimeStats } from "@/lib/data";
import { STAGES, fmtSec, latencyLevel, SLOW_SEC } from "@/lib/response-time";
import { useChartTip, InfoTip } from "./ChartTip";
import { displayName } from "@/lib/format";
import { useWorkspace } from "./workspace-context";
import { useTerms } from "./agent-profile-context";

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

const fmtDay = (d: string, long = false) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString(undefined, long
    ? { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }
    : { month: "short", day: "numeric", timeZone: "UTC" });

/* ── Trend: two lines, labelled at their ends — no legend to read ─────────── */
function Trend({ daily }: { daily: ResponseTimeStats["daily"] }) {
  const [ref, W] = useWidth<HTMLDivElement>();
  const tip = useChartTip();
  const [hover, setHover] = useState<number | null>(null);
  const H = 260, m = { t: 12, r: 92, b: 24, l: 34 };
  const iw = Math.max(10, W - m.l - m.r), ih = H - m.t - m.b;
  const ymax = Math.max(3, Math.ceil(Math.max(...daily.map((d) => d.p90))));
  const x = (i: number) => m.l + (daily.length <= 1 ? iw / 2 : (i / (daily.length - 1)) * iw);
  const y = (v: number) => m.t + ih - (Math.min(v, ymax) / ymax) * ih;
  const path = (k: "p50" | "p90") => daily.map((d, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(d[k]).toFixed(1)}`).join("");
  const step = ymax > 8 ? 2 : 1;
  const ticksY = Array.from({ length: Math.floor(ymax / step) + 1 }, (_, i) => i * step);
  const ticksX = daily.length > 2 ? [0, Math.floor((daily.length - 1) / 2), daily.length - 1] : daily.map((_, i) => i);
  const last = daily[daily.length - 1];
  const i = hover ?? daily.length - 1;
  // keep the two end labels from colliding
  let yMed = y(last.p50) + 4, yP90 = y(last.p90) + 4;
  if (yMed - yP90 < 14) yP90 = yMed - 14;

  return (
    <div ref={ref} className="pf-trend">
      {W > 0 && (
        <svg width={W} height={H} role="img" aria-label="Median and slowest-10% response time per day">
          {ticksY.map((v) => (
            <g key={v}>
              <line x1={m.l} x2={m.l + iw} y1={y(v)} y2={y(v)} stroke="var(--tl-grid)" />
              <text x={m.l - 8} y={y(v) + 4} textAnchor="end" className="pf-ax">{v}s</text>
            </g>
          ))}
          {ticksX.map((k) => (
            <text key={k} x={x(k)} y={H - 4} textAnchor={daily.length <= 1 ? "middle" : k === 0 ? "start" : k === daily.length - 1 ? "end" : "middle"} className="pf-ax">{fmtDay(daily[k].d)}</text>
          ))}
          <line x1={m.l} x2={m.l + iw} y1={y(1)} y2={y(1)} stroke="var(--success)" strokeWidth={1.5} strokeDasharray="3 4" />
          <text x={m.l + iw + 8} y={y(1) + 4} className="pf-end pf-target">1s goal</text>
          {daily.length > 1 && (
            <>
              <path d={path("p90")} fill="none" stroke="var(--muted-2)" strokeWidth={2} strokeDasharray="5 4" strokeLinejoin="round" />
              <path d={path("p50")} fill="none" stroke="var(--text)" strokeWidth={2} strokeLinejoin="round" />
            </>
          )}
          {hover != null && <line x1={x(i)} x2={x(i)} y1={m.t} y2={m.t + ih} stroke="var(--muted-2)" />}
          <circle cx={x(i)} cy={y(daily[i].p90)} r={4} fill="var(--muted-2)" stroke="var(--bg)" strokeWidth={2} />
          <circle cx={x(i)} cy={y(daily[i].p50)} r={4} fill="var(--text)" stroke="var(--bg)" strokeWidth={2} />
          <text x={m.l + iw + 8} y={yMed} className="pf-end"><tspan fontWeight={700}>{fmtSec(last.p50)}</tspan> median</text>
          <text x={m.l + iw + 8} y={yP90} className="pf-end pf-muted"><tspan fontWeight={700}>{fmtSec(last.p90)}</tspan> slow 10%</text>
          <rect
            x={m.l} y={m.t} width={iw} height={ih} fill="transparent"
            onPointerMove={(ev) => {
              const r = (ev.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
              const k = daily.length <= 1 ? 0 : Math.max(0, Math.min(daily.length - 1, Math.round(((ev.clientX - r.left - m.l) / iw) * (daily.length - 1))));
              setHover(k);
              const d = daily[k];
              tip.show(ev, {
                title: `${fmtDay(d.d, true)} · ${d.n} replies`,
                rows: [
                  { label: "Median", value: fmtSec(d.p50, 2), color: "var(--text)" },
                  { label: "Slowest 10%", value: fmtSec(d.p90, 2), color: "var(--muted-2)" },
                ],
              });
            }}
            onPointerLeave={() => { setHover(null); tip.hide(); }}
          />
        </svg>
      )}
      {tip.node}
    </div>
  );
}

/* ── Breakdown: one bar, labels inside, toggle instead of a second chart ──── */
function Breakdown({ stats }: { stats: ResponseTimeStats }) {
  const tip = useChartTip();
  const [which, setWhich] = useState<"typical" | "slow">("typical");
  const r = stats[which];
  if (!r || !r.n) return <div className="empty">No data.</div>;
  const total = r.eot + r.llm + r.tts + r.other;
  const max = Math.max(
    (stats.typical?.eot ?? 0) + (stats.typical?.llm ?? 0) + (stats.typical?.tts ?? 0) + (stats.typical?.other ?? 0),
    (stats.slow?.eot ?? 0) + (stats.slow?.llm ?? 0) + (stats.slow?.tts ?? 0) + (stats.slow?.other ?? 0),
    total,
  );
  return (
    <div>
      <div className="pf-seg" role="tablist">
        <button type="button" className={which === "typical" ? "on" : ""} onClick={() => setWhich("typical")}>Typical reply</button>
        <button type="button" className={which === "slow" ? "on" : ""} onClick={() => setWhich("slow")}>Slowest 10%</button>
      </div>
      <div className="pf-bd">
        <div className="pf-bd-bar" style={{ width: `${(total / max) * 100}%` }}>
          {STAGES.map((s) => {
            const v = r[s.key];
            if (v < 0.05) return null;
            const pct = (v / total) * 100;
            return (
              <span
                key={s.key}
                style={{ width: `${pct}%`, background: s.fill }}
                onPointerMove={(ev) => tip.show(ev, {
                  title: s.label,
                  rows: [{ label: "Average", value: fmtSec(v, 2) }, { label: "Share", value: `${Math.round(pct)}%` }],
                })}
                onPointerLeave={tip.hide}
              />
            );
          })}
        </div>
        <b className="pf-bd-total">{fmtSec(total)}</b>
      </div>
      <div className="pf-bd-keys">
        {STAGES.map((s) => (
          <div key={s.key} className={r[s.key] < 0.05 ? "dim" : ""}>
            <i style={{ background: s.fill }} />
            <span>{s.short}</span>
            <b>{fmtSec(r[s.key])}</b>
          </div>
        ))}
      </div>
      {tip.node}
    </div>
  );
}

const niceName = (n: string | null) => displayName(n) ?? "Unknown";

/* ── Slowest sessions: median dot, line out to the slowest reply, shared scale with the slow mark ── */
function Slowest({ worst }: { worst: ResponseTimeStats["worst"] }) {
  const wsPath = useWorkspace().path;
  const tip = useChartTip();
  const rows = worst.slice(0, 6);
  const top = Math.max(SLOW_SEC + 1, Math.ceil(Math.max(...rows.map((w) => w.max))));
  const at = (v: number) => `${(Math.min(v, top) / top) * 100}%`;
  return (
    <div className="pf-list">
      <div className="pf-axis" aria-hidden="true">
        <span />
        <span className="pf-track">
          <span className="pf-axis-l" style={{ left: "0%" }}>0</span>
          <span className="pf-axis-l slow" style={{ left: at(SLOW_SEC) }}>{SLOW_SEC}s slow</span>
          <span className="pf-axis-l" style={{ left: "100%" }}>{top}s</span>
        </span>
        <span />
      </div>
      {rows.map((w) => (
        <Link
          key={w.id}
          href={`${wsPath}/sessions/${w.id}?tab=response-time`}
          prefetch={false}
          className="pf-row"
          onMouseMove={(e) => tip.show(e, {
            title: niceName(w.name),
            rows: [
              { label: "Median reply", value: fmtSec(w.p50) },
              { label: "Slowest reply", value: fmtSec(w.max) },
              { label: "Slow replies", value: `${w.slow} of ${w.n}` },
            ],
            note: fmtDay(w.created_at.slice(0, 10), true),
          })}
          onMouseLeave={tip.hide}
        >
          <span className="pf-name">{niceName(w.name)}</span>
          <span className="pf-track" aria-hidden="true">
            <i className="pf-slow" style={{ left: at(SLOW_SEC) }} />
            <i className="pf-range" style={{ left: at(w.p50), width: `calc(${at(w.max)} - ${at(w.p50)})` }} />
            <i className="pf-cap" style={{ left: at(w.max) }} />
            <i className={`pf-dot ${latencyLevel(w.p50)}`} style={{ left: at(w.p50) }} />
          </span>
          <b>{fmtSec(w.p50)}</b>
        </Link>
      ))}
      {tip.node}
    </div>
  );
}

export default function PerformanceView({ stats }: { stats: ResponseTimeStats }) {
  const { person } = useTerms();
  return (
    <>
      <div className="stats-strip pf-kpis">
        <div className="stat-tile">
          <div className="st-l">Typical reply <InfoTip>Median time from the {person} finishing speaking to the agent starting to reply.</InfoTip></div>
          <div className="st-v">{fmtSec(stats.p50)}</div>
        </div>
        <div className="stat-tile">
          <div className="st-l">Slowest 10% <InfoTip>9 in 10 replies are faster than this.</InfoTip></div>
          <div className="st-v">{fmtSec(stats.p90)}</div>
        </div>
        <div className="stat-tile">
          <div className="st-l">Slow replies <InfoTip>Share of replies that took {SLOW_SEC} seconds or longer.</InfoTip></div>
          <div className="st-v">{Math.round((stats.over3 ?? 0) * 100)}%</div>
        </div>
        <div className="stat-tile">
          <div className="st-l">Replies measured</div>
          <div className="st-v">{stats.n.toLocaleString()}</div>
        </div>
      </div>

      <section className="card pf-card">
        <div className="card-h"><span>Response time per day</span></div>
        <div className="card-b"><Trend daily={stats.daily} /></div>
      </section>

      <div className="pf-grid">
        <section className="card pf-card">
          <div className="card-h">
            <span className="pf-h">Where the time goes
              <InfoTip>
                Waiting = the agent’s fixed pause to be sure the {person} has finished (endpointing min/max delay).
                Model = time to the first word. Voice = time to the first audio. Tools/other = tool calls and retries.
              </InfoTip>
            </span>
          </div>
          <div className="card-b"><Breakdown stats={stats} /></div>
        </section>
        <section className="card pf-card">
          <div className="card-h"><span>Slowest sessions</span><span className="muted pf-hint pf-key"><i className="pf-key-dot" />median<i className="pf-key-line" />slowest reply</span></div>
          <div className="card-b pf-list-wrap"><Slowest worst={stats.worst} /></div>
        </section>
      </div>
    </>
  );
}
