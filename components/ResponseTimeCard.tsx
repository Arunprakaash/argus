"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { ResponseTimeStats } from "@/lib/data";
import { STAGES, fmtSec, SLOW_SEC } from "@/lib/response-time";
import { useChartTip } from "./ChartTip";
import { StageLegend } from "./ResponseTimePanel";
import { LocalTime } from "./timezone";

const OPEN_KEY = "argus.responseTime.open";
const BIN = 0.5;
const OVERFLOW_BIN = 16; // 8 s+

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
  new Date(`${d}T00:00:00Z`).toLocaleDateString(undefined, long ? { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" } : { month: "short", day: "numeric", timeZone: "UTC" });

function Trend({ daily }: { daily: ResponseTimeStats["daily"] }) {
  const [ref, W] = useWidth<HTMLDivElement>();
  const tip = useChartTip();
  const [hover, setHover] = useState<number | null>(null);
  const H = 200, m = { t: 10, r: 10, b: 22, l: 36 };
  const iw = Math.max(10, W - m.l - m.r), ih = H - m.t - m.b;
  const ymax = Math.max(2, Math.ceil(Math.max(...daily.map((d) => d.p90)) + 0.5));
  const x = (i: number) => m.l + (daily.length <= 1 ? iw / 2 : (i / (daily.length - 1)) * iw);
  const y = (v: number) => m.t + ih - (Math.min(v, ymax) / ymax) * ih;
  const path = (k: "p50" | "p90") => daily.map((d, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(d[k]).toFixed(1)}`).join("");
  const step = ymax > 8 ? 2 : 1;
  const ticksY = Array.from({ length: Math.floor(ymax / step) + 1 }, (_, i) => i * step);
  const ticksX = daily.length > 2 ? [0, Math.floor((daily.length - 1) / 2), daily.length - 1] : daily.map((_, i) => i);

  return (
    <div ref={ref}>
      {W > 0 && (
        <svg width={W} height={H} role="img" aria-label="Daily median and slowest-10% response time">
          {ticksY.map((v) => (
            <g key={v}>
              <line x1={m.l} x2={W - m.r} y1={y(v)} y2={y(v)} stroke="var(--tl-grid)" />
              <text x={m.l - 6} y={y(v) + 4} textAnchor="end" className="rtc-ax">{v} s</text>
            </g>
          ))}
          {ticksX.map((i) => (
            <text key={i} x={x(i)} y={H - 5} textAnchor={daily.length <= 1 ? "middle" : i === 0 ? "start" : i === daily.length - 1 ? "end" : "middle"} className="rtc-ax">{fmtDay(daily[i].d)}</text>
          ))}
          <line x1={m.l} x2={W - m.r} y1={y(1)} y2={y(1)} stroke="var(--rt-good)" strokeWidth={1.5} strokeDasharray="4 4" />
          {daily.length > 1 ? (
            <>
              <path d={path("p90")} fill="none" stroke="var(--muted-2)" strokeWidth={2} strokeDasharray="5 4" strokeLinejoin="round" />
              <path d={path("p50")} fill="none" stroke="var(--text)" strokeWidth={2} strokeLinejoin="round" />
            </>
          ) : null}
          {(daily.length <= 1 ? daily.map((_, i) => i) : hover != null ? [hover] : [daily.length - 1]).map((i) => (
            <g key={`d${i}`}>
              {hover != null && <line x1={x(i)} x2={x(i)} y1={m.t} y2={m.t + ih} stroke="var(--muted-2)" />}
              <circle cx={x(i)} cy={y(daily[i].p90)} r={4} fill="var(--muted-2)" stroke="var(--bg)" strokeWidth={2} />
              <circle cx={x(i)} cy={y(daily[i].p50)} r={4} fill="var(--text)" stroke="var(--bg)" strokeWidth={2} />
            </g>
          ))}
          <rect
            x={m.l} y={m.t} width={iw} height={ih} fill="transparent"
            onPointerMove={(ev) => {
              const r = (ev.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
              const i = daily.length <= 1 ? 0 : Math.max(0, Math.min(daily.length - 1, Math.round(((ev.clientX - r.left - m.l) / iw) * (daily.length - 1))));
              setHover(i);
              const d = daily[i];
              tip.show(ev, {
                title: `${fmtDay(d.d, true)} · ${d.n} replies`,
                rows: [
                  { label: "Typical (median)", value: fmtSec(d.p50, 2), color: "var(--text)" },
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

function Breakdown({ stats }: { stats: ResponseTimeStats }) {
  const tip = useChartTip();
  const rows = [
    { name: "Typical reply", sub: "fastest 90%", r: stats.typical },
    { name: "Slowest 10%", sub: "of replies", r: stats.slow },
  ].filter((x) => x.r && x.r.n > 0) as { name: string; sub: string; r: NonNullable<ResponseTimeStats["typical"]> }[];
  const tot = (r: NonNullable<ResponseTimeStats["typical"]>) => r.eot + r.llm + r.tts + r.other;
  const max = Math.max(...rows.map((x) => tot(x.r)), 1);
  return (
    <div className="rtc-bd">
      {rows.map((row) => (
        <div key={row.name} className="rtc-bd-row">
          <div className="rtc-bd-h"><b>{row.name}</b> <span className="muted">{row.sub} · average</span></div>
          <div className="rtc-bd-bar">
            <div
              className="rt-bar" style={{ height: 24, width: `${(tot(row.r) / max) * 86}%` }}
              onPointerMove={(ev) => tip.show(ev, {
                title: `${row.name} · average of ${row.r.n.toLocaleString()} replies`,
                rows: STAGES.map((s) => ({ label: s.short, value: fmtSec(row.r[s.key], 2), color: s.color })),
                total: { label: "Total", value: fmtSec(tot(row.r), 2) },
              })}
              onPointerLeave={tip.hide}
            >
              {STAGES.map((s) => row.r[s.key] > 0.005 && (
                <span key={s.key} style={{ width: `${(row.r[s.key] / tot(row.r)) * 100}%`, background: s.color }} />
              ))}
            </div>
            <b className="rtc-bd-tot">{fmtSec(tot(row.r))}</b>
          </div>
          <div className="rtc-bd-vals">
            {STAGES.map((s) => (
              <span key={s.key}><i className="rt-key" style={{ background: s.color }} />{s.short} {row.r[s.key].toFixed(1)}</span>
            ))}
          </div>
        </div>
      ))}
      {tip.node}
    </div>
  );
}

function Histogram({ hist, n }: { hist: ResponseTimeStats["hist"]; n: number }) {
  const [ref, W] = useWidth<HTMLDivElement>();
  const tip = useChartTip();
  const bins = Array.from({ length: OVERFLOW_BIN + 1 }, (_, b) => ({ b, n: hist.find((h) => h.b === b)?.n ?? 0 }));
  const H = 180, m = { t: 16, r: 4, b: 22, l: 34 };
  const iw = Math.max(10, W - m.l - m.r), ih = H - m.t - m.b;
  const raw = Math.max(1, ...bins.map((b) => b.n));
  const mag = 10 ** Math.floor(Math.log10(raw));
  const ystep = ([1, 2, 2.5, 5, 10].map((f) => f * mag).find((st) => raw / st <= 4)) ?? mag * 10;
  const ymax = Math.ceil(raw / ystep) * ystep;
  const yticks = Array.from({ length: Math.round(ymax / ystep) + 1 }, (_, i) => i * ystep);
  const bw = iw / bins.length;
  const y = (v: number) => m.t + ih - (v / ymax) * ih;
  const firstNonEmpty = bins.find((b) => b.n > 0)?.b ?? 0;
  return (
    <div ref={ref}>
      {W > 0 && (
        <svg width={W} height={H} role="img" aria-label="Replies by response time">
          {yticks.map((v) => (
            <g key={v}>
              <line x1={m.l} x2={W - m.r} y1={y(v)} y2={y(v)} stroke="var(--tl-grid)" />
              <text x={m.l - 6} y={y(v) + 4} textAnchor="end" className="rtc-ax">{v.toLocaleString()}</text>
            </g>
          ))}
          {bins.map(({ b, n: c }) => {
            const x0 = m.l + b * bw;
            const top = y(c), r = Math.min(4, (bw - 2) / 2, ih - (top - m.t));
            const fill = b * BIN >= SLOW_SEC ? "var(--rt-serious)" : "var(--muted-2)";
            const label = b === OVERFLOW_BIN ? `${b * BIN} s or more` : `${b * BIN}–${(b + 1) * BIN} s`;
            return (
              <g key={b}>
                {c > 0 && (
                  <path
                    d={`M${x0 + 1},${m.t + ih} V${top + r} Q${x0 + 1},${top} ${x0 + 1 + r},${top} H${x0 + bw - 1 - r} Q${x0 + bw - 1},${top} ${x0 + bw - 1},${top + r} V${m.t + ih} Z`}
                    fill={fill}
                  />
                )}
                <rect
                  x={x0} y={m.t} width={bw} height={ih} fill="transparent"
                  onPointerMove={(ev) => tip.show(ev, { title: label, rows: [{ label: "Replies", value: c.toLocaleString() }, { label: "Share", value: `${((c / Math.max(1, n)) * 100).toFixed(1)}%` }] })}
                  onPointerLeave={tip.hide}
                />
                {b % 4 === 0 && <text x={x0} y={H - 5} className="rtc-ax">{b === OVERFLOW_BIN ? `${b * BIN}+ s` : `${b * BIN} s`}</text>}
              </g>
            );
          })}
          {firstNonEmpty >= 2 && (
            <g>
              <line x1={m.l + firstNonEmpty * bw} x2={m.l + firstNonEmpty * bw} y1={m.t - 8} y2={m.t + ih} stroke="var(--muted-2)" strokeDasharray="3 3" />
              <text x={m.l + firstNonEmpty * bw - 6} y={m.t + 2} textAnchor="end" className="rtc-ann">nothing under {firstNonEmpty * BIN} s</text>
            </g>
          )}
        </svg>
      )}
      {tip.node}
    </div>
  );
}

export default function ResponseTimeCard({ stats }: { stats: ResponseTimeStats }) {
  const [open, setOpen] = useState(true);

  useEffect(() => {
    try { const v = localStorage.getItem(OPEN_KEY); if (v != null) setOpen(v === "1"); } catch {}
    const onHash = () => {
      if (location.hash === "#response-time") {
        setOpen(true);
        document.getElementById("response-time")?.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    };
    onHash();
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  const toggle = () => setOpen((o) => { try { localStorage.setItem(OPEN_KEY, o ? "0" : "1"); } catch {} return !o; });

  const waitAvg = stats.typical?.eot ?? 0;
  const under = stats.hist.filter((h) => h.b < 4).reduce((a, h) => a + h.n, 0);

  return (
    <section id="response-time" className="card rtc">
      <button type="button" className="rtc-head" onClick={toggle} aria-expanded={open}>
        <span className="rtc-title">Response time</span>
        <span className="rtc-sum">
          Typical <b>{fmtSec(stats.p50)}</b> · slowest 10% <b>{fmtSec(stats.p90)}</b> · {Math.round((stats.over3 ?? 0) * 100)}% take {SLOW_SEC} s+
        </span>
        <span className="rtc-chev" aria-hidden>{open ? "▲" : "▼"}</span>
      </button>
      {open && (
        <div className="card-b">
          <p className="rtc-def">Time from the candidate finishing speaking to the agent starting to reply. {stats.n.toLocaleString()} replies across {stats.sessions} sessions.</p>
          {waitAvg >= 1 && (
            <div className="rt-note">
              {under === 0 && <b>No reply in this period came back in under 2 seconds. </b>}
              About <b>{fmtSec(waitAvg)}</b> of every reply is the agent waiting to be sure the candidate has finished
              (its endpointing min/max delay). That wait is a setting: shorter replies faster, but risks cutting candidates off.
              {stats.slow && stats.slow.other > 1 && <> The slowest replies also spend ~{fmtSec(stats.slow.other)} on tool calls or retries.</>}
            </div>
          )}
          <div className="rtc-headline">
            <div><div className="v">{fmtSec(stats.p50)}</div><div className="l">Typical reply (median)</div></div>
            <div><div className="v">{fmtSec(stats.p90)}</div><div className="l">Slowest 10%</div></div>
            <div><div className="v">{fmtSec(stats.p99)}</div><div className="l">Slowest 1%</div></div>
            <div><div className="v">{Math.round((stats.over3 ?? 0) * 100)}%</div><div className="l">Replies taking {SLOW_SEC} s or more</div></div>
          </div>
          <div className="rtc-grid">
            <div>
              <p className="rtc-ct">Daily trend</p>
              <div className="rt-legend">
                <span><i className="rtc-line" style={{ borderColor: "var(--text)" }} />Typical (median)</span>
                <span><i className="rtc-line dash" style={{ borderColor: "var(--muted-2)" }} />Slowest 10%</span>
                <span><i className="rtc-line dash" style={{ borderColor: "var(--rt-good)" }} />1 s target</span>
              </div>
              <Trend daily={stats.daily} />
            </div>
            <div>
              <p className="rtc-ct">Where the time goes</p>
              <StageLegend />
              <Breakdown stats={stats} />
            </div>
          </div>
          <div className="rtc-grid">
            <div>
              <p className="rtc-ct">How replies are spread</p>
              <div className="rt-legend">
                <span><i className="rt-key" style={{ background: "var(--muted-2)" }} />Under {SLOW_SEC} s</span>
                <span><i className="rt-key" style={{ background: "var(--rt-serious)" }} />{SLOW_SEC} s or slower</span>
              </div>
              <Histogram hist={stats.hist} n={stats.n} />
            </div>
            <div>
              <p className="rtc-ct">Slowest sessions</p>
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Candidate</th><th>Date</th><th className="num">Replies</th><th className="num">Typical</th><th className="num">Slowest</th></tr></thead>
                  <tbody>
                    {stats.worst.map((w) => (
                      <tr key={w.id} className="clickable">
                        <td><Link href={`/dashboard/sessions/${w.id}?tab=response-time`} prefetch={false}>{w.name || "Unknown"}</Link></td>
                        <td className="muted"><LocalTime iso={w.created_at} /></td>
                        <td className="num">{w.n}</td>
                        <td className="num"><b>{fmtSec(w.p50)}</b></td>
                        <td className="num">{fmtSec(w.max)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
