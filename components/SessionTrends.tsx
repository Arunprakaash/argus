"use client";

import { useState, type ReactNode } from "react";
import { useWidth } from "./use-width";
import { useChartTip, InfoTip, type TipContent } from "./ChartTip";
import { fmtUsd } from "@/lib/cost";
import type { AgentProfile } from "@/lib/agent-profile";
import { useAgentProfile } from "./agent-profile-context";
import {
  RATES, bucketLabel, rateOf, rollingRates, rollingWindow, totalCost, totalCounts,
  type RateKey, type TrendBucket, type TrendPoint, type Trends,
} from "@/lib/trends";

const pct = (v: number | null) => (v == null ? "—" : `${Math.round(v * 100)}%`);
const per = (bucket: TrendBucket) => (bucket === "week" ? "per week" : "per day");
const rollingLabel = (bucket: TrendBucket) => (rollingWindow(bucket) > 1 ? `rolling ${rollingWindow(bucket)} days` : "per week");

/** Stacked bottom-up; colour follows the outcome on every chart. */
const OUTCOMES: { label: string; color: string; count: (p: TrendPoint) => number }[] = [
  { label: "Completed", color: "var(--rt-voice)", count: (p) => p.completed },
  { label: "Not completed", color: "var(--rt-other)", count: (p) => p.abandoned },
  { label: "Live or error", color: "var(--rt-wait)", count: (p) => Math.max(0, p.sessions - p.completed - p.abandoned) },
];

/**
 * The quality lines, all "lower is better". `needs` is the profile setting a
 * line comes from; `info` is what its tile counts.
 */
const LINES: { key: RateKey; color: string; needs: keyof AgentProfile | null; info: string }[] = [
  { key: "missed", color: "var(--rt-model)", needs: "coverage",
    info: "Share of completed sessions where the agent never asked one of the fixed questions, per the coverage re-check." },
  { key: "closedEarly", color: "var(--tr-early)", needs: "completion",
    info: "Share of analysed sessions where the agent tried to wrap up with something unfinished and its completion check sent it back." },
  { key: "talkedOver", color: "var(--tr-talk)", needs: null,
    info: "Share of analysed sessions where the agent started speaking at the same moment as the person and was cut short." },
];

/** The lines this workspace's agent can produce. */
function useLines() {
  const profile = useAgentProfile();
  return LINES.filter((l) => !l.needs || !!profile[l.needs]);
}

/* ── Chart frame: shared scales, grid, axis labels and the hover band ──────── */

const M = { t: 12, r: 16, b: 24, l: 44 };
/** Surface gap between stacked segments. */
const GAP = 2;
/** Room right of the plot for the rate lines' end labels ("12% missed questions"). */
const END_LABEL_W = 140;
/** Axis money: a plain $0 at the baseline. */
const fmtUsdAxis = (v: number) => (v === 0 ? "$0" : fmtUsd(v));

/** A round step (1, 2, 5 × 10ⁿ) giving about `target` grid lines up to `max`. */
function niceStep(max: number, target = 4): number {
  const raw = Math.max(max, 1e-9) / target;
  const mag = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 5, 10].map((k) => k * mag).find((s) => s >= raw) ?? 10 * mag;
}

/** Rect with only its top corners rounded: the data end, anchored to the baseline. */
function barPath(x: number, y: number, w: number, h: number, r: number): string {
  const rr = Math.min(r, w / 2, h);
  return `M${x},${y + h}V${y + rr}Q${x},${y} ${x + rr},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + h}Z`;
}

type Frame = {
  W: number; H: number; iw: number; ih: number;
  /** Centre of bucket i. */
  cx: (i: number) => number;
  barW: number;
  y: (v: number) => number;
};

function useFrame(n: number, yMax: number, H: number, right = M.r) {
  const [ref, W] = useWidth<HTMLDivElement>();
  const iw = Math.max(10, W - M.l - right), ih = H - M.t - M.b;
  const step = iw / Math.max(1, n);
  const frame: Frame = {
    W, H, iw, ih,
    cx: (i) => M.l + step * (i + 0.5),
    barW: Math.max(2, Math.min(28, step * 0.7)),
    y: (v) => M.t + ih - (Math.min(v, yMax) / yMax) * ih,
  };
  const indexAt = (clientX: number, svg: SVGSVGElement) => {
    const k = Math.floor((clientX - svg.getBoundingClientRect().left - M.l) / step);
    return Math.max(0, Math.min(n - 1, k));
  };
  return { ref, frame, indexAt };
}

function Axes({ f, ticks, fmt, points, bucket }: {
  f: Frame; ticks: number[]; fmt: (v: number) => string; points: TrendPoint[]; bucket: TrendBucket;
}) {
  const n = points.length;
  const xs = n > 2 ? [0, Math.floor((n - 1) / 2), n - 1] : points.map((_, i) => i);
  return (
    <>
      {ticks.map((v) => (
        <g key={v}>
          <line x1={M.l} x2={M.l + f.iw} y1={f.y(v)} y2={f.y(v)} stroke="var(--tl-grid)" />
          <text x={M.l - 8} y={f.y(v) + 4} textAnchor="end" className="pf-ax">{fmt(v)}</text>
        </g>
      ))}
      {xs.map((i) => (
        <text key={i} x={f.cx(i)} y={f.H - 4} textAnchor={n > 2 && i === 0 ? "start" : n > 2 && i === n - 1 ? "end" : "middle"} className="pf-ax">
          {bucketLabel(points[i].d, bucket)}
        </text>
      ))}
    </>
  );
}

/** Invisible hit area over the plot: the hovered bucket gets a band and a tooltip. */
function HoverLayer({ f, n, indexAt, onHover, tipFor, tip }: {
  f: Frame; n: number;
  indexAt: (x: number, svg: SVGSVGElement) => number;
  onHover: (i: number | null) => void;
  tipFor: (i: number) => TipContent;
  tip: ReturnType<typeof useChartTip>;
}) {
  return (
    <rect
      x={M.l} y={M.t} width={f.iw} height={f.ih} fill="transparent"
      onPointerMove={(ev) => {
        if (!n) return;
        const i = indexAt(ev.clientX, ev.currentTarget.ownerSVGElement as SVGSVGElement);
        onHover(i);
        tip.show(ev, tipFor(i));
      }}
      onPointerLeave={() => { onHover(null); tip.hide(); }}
    />
  );
}

function Legend({ items, line = false }: { items: { label: string; color: string }[]; line?: boolean }) {
  return (
    <span className="tr-legend">
      {items.map((it) => (
        <span key={it.label}><i className={line ? "line" : ""} style={line ? { borderTopColor: it.color } : { background: it.color }} />{it.label}</span>
      ))}
    </span>
  );
}

/* ── Sessions per bucket: stacked by outcome ─────────────────────────────── */

function SessionsChart({ points, bucket }: { points: TrendPoint[]; bucket: TrendBucket }) {
  const tip = useChartTip();
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...points.map((p) => p.sessions));
  const step = Math.max(1, niceStep(max));
  const yMax = Math.ceil(max / step) * step;
  const { ref, frame: f, indexAt } = useFrame(points.length, yMax, 220);
  const ticks = Array.from({ length: yMax / step + 1 }, (_, i) => i * step);

  return (
    <div ref={ref} className="tr-chart">
      {f.W > 0 && (
        <svg width={f.W} height={f.H} role="img" aria-label={`Sessions ${per(bucket)} by outcome`}>
          <Axes f={f} ticks={ticks} fmt={String} points={points} bucket={bucket} />
          {hover != null && <rect x={f.cx(hover) - f.barW / 2 - 4} y={M.t} width={f.barW + 8} height={f.ih} fill="var(--panel)" />}
          {points.map((p, i) => {
            const parts = OUTCOMES.map((o) => ({ o, v: o.count(p) })).filter((s) => s.v > 0);
            let base = 0;
            return (
              <g key={p.d}>
                {parts.map(({ o, v }, k) => {
                  const y0 = f.y(base), y1 = f.y(base + v);
                  base += v;
                  const h = Math.max(1, y0 - y1 - (k > 0 ? GAP : 0));
                  const x = f.cx(i) - f.barW / 2;
                  return k === parts.length - 1
                    ? <path key={o.label} d={barPath(x, y0 - (k > 0 ? GAP : 0) - h, f.barW, h, 4)} fill={o.color} />
                    : <rect key={o.label} x={x} y={y0 - (k > 0 ? GAP : 0) - h} width={f.barW} height={h} fill={o.color} />;
                })}
              </g>
            );
          })}
          <HoverLayer
            f={f} n={points.length} indexAt={indexAt} onHover={setHover} tip={tip}
            tipFor={(i) => {
              const p = points[i];
              return {
                title: bucketLabel(p.d, bucket, true),
                rows: OUTCOMES.map((o) => ({ label: o.label, value: String(o.count(p)), color: o.color })),
                total: { label: "Sessions", value: String(p.sessions) },
              };
            }}
          />
        </svg>
      )}
      {tip.node}
    </div>
  );
}

/* ── Rates per bucket: one line each, a gap where nothing was measured ──── */

function RatesChart({ points, bucket }: { points: TrendPoint[]; bucket: TrendBucket }) {
  const tip = useChartTip();
  const [hover, setHover] = useState<number | null>(null);
  const { ref, frame: f, indexAt } = useFrame(points.length, 1, 220, END_LABEL_W);
  const window = rollingWindow(bucket);
  const lines = useLines();
  const series = lines.map((l) => ({ ...l, values: rollingRates(points, l.key, window) }));

  const segments = (values: (number | null)[]) => {
    const out: string[] = [];
    let d = "";
    values.forEach((v, i) => {
      if (v == null) { if (d) out.push(d); d = ""; return; }
      d += `${d ? "L" : "M"}${f.cx(i).toFixed(1)},${f.y(v).toFixed(1)}`;
    });
    if (d) out.push(d);
    return out;
  };
  // A lone point between gaps has no line to show it: give it a dot.
  const lone = (values: (number | null)[], i: number) => values[i] != null && values[i - 1] == null && values[i + 1] == null;

  // End labels: each line's last value, pushed apart so they never overlap.
  const lastIndex = (values: (number | null)[]) => {
    for (let i = values.length - 1; i >= 0; i--) if (values[i] != null) return i;
    return -1;
  };
  const ends = series
    .map((s) => {
      const i = lastIndex(s.values);
      return i < 0 ? null : { s, v: s.values[i]!, y: f.y(s.values[i]!) + 4 };
    })
    .filter((e): e is NonNullable<typeof e> => e != null)
    .sort((a, b) => a.y - b.y);
  for (let k = 1; k < ends.length; k++) ends[k].y = Math.max(ends[k].y, ends[k - 1].y + 13);

  return (
    <div ref={ref} className="tr-chart">
      {f.W > 0 && (
        <svg width={f.W} height={f.H} role="img" aria-label={`${lines.map((l) => RATES[l.key].label).join(", ")} rates, ${rollingLabel(bucket)}`}>
          <Axes f={f} ticks={[0, 0.25, 0.5, 0.75, 1]} fmt={pct} points={points} bucket={bucket} />
          {hover != null && <line x1={f.cx(hover)} x2={f.cx(hover)} y1={M.t} y2={M.t + f.ih} stroke="var(--muted-2)" />}
          {series.map((s) => (
            <g key={s.key}>
              {segments(s.values).map((d) => <path key={d} d={d} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" />)}
              {s.values.map((v, i) => (v != null && (lone(s.values, i) || hover === i))
                ? <circle key={i} cx={f.cx(i)} cy={f.y(v)} r={4} fill={s.color} stroke="var(--bg)" strokeWidth={2} />
                : null)}
            </g>
          ))}
          {ends.map((e) => (
            <text key={e.s.key} x={M.l + f.iw + 8} y={e.y} className="pf-end"><tspan fontWeight={700}>{pct(e.v)}</tspan> {RATES[e.s.key].label.toLowerCase()}</text>
          ))}
          <HoverLayer
            f={f} n={points.length} indexAt={indexAt} onHover={setHover} tip={tip}
            tipFor={(i) => {
              const p = points[i];
              return {
                title: bucketLabel(p.d, bucket, true),
                rows: series.map((s) => ({ label: RATES[s.key].label, value: pct(s.values[i]), color: s.color })),
                note: window > 1
                  ? `Over the ${window} days to here. This day: ${lines.map((l) => {
                      const r = RATES[l.key];
                      return `${r.label.toLowerCase()} ${p[r.whole] ? `${p[r.part]} of ${p[r.whole]}` : "—"}`;
                    }).join(", ")}.`
                  : undefined,
              };
            }}
          />
        </svg>
      )}
      {tip.node}
    </div>
  );
}

/* ── Cost per bucket ─────────────────────────────────────────────────────── */

function CostChart({ points, bucket }: { points: TrendPoint[]; bucket: TrendBucket }) {
  const tip = useChartTip();
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(0.01, ...points.map((p) => p.costUsd ?? 0));
  const step = niceStep(max);
  const yMax = Math.ceil(max / step) * step;
  const { ref, frame: f, indexAt } = useFrame(points.length, yMax, 220);
  const ticks = Array.from({ length: Math.round(yMax / step) + 1 }, (_, i) => i * step);

  return (
    <div ref={ref} className="tr-chart">
      {f.W > 0 && (
        <svg width={f.W} height={f.H} role="img" aria-label={`Cost ${per(bucket)}`}>
          <Axes f={f} ticks={ticks} fmt={fmtUsdAxis} points={points} bucket={bucket} />
          {hover != null && <rect x={f.cx(hover) - f.barW / 2 - 4} y={M.t} width={f.barW + 8} height={f.ih} fill="var(--panel)" />}
          {points.map((p, i) => {
            if (!p.costUsd) return null;
            const h = Math.max(1, f.y(0) - f.y(p.costUsd));
            return <path key={p.d} d={barPath(f.cx(i) - f.barW / 2, f.y(0) - h, f.barW, h, 4)} fill="var(--primary)" />;
          })}
          <HoverLayer
            f={f} n={points.length} indexAt={indexAt} onHover={setHover} tip={tip}
            tipFor={(i) => {
              const p = points[i];
              return {
                title: bucketLabel(p.d, bucket, true),
                rows: [
                  { label: "Cost", value: p.costUsd != null ? fmtUsd(p.costUsd) : "—" },
                  { label: "Per session", value: p.costUsd != null && p.sessions ? fmtUsd(p.costUsd / p.sessions) : "—" },
                ],
              };
            }}
          />
        </svg>
      )}
      {tip.node}
    </div>
  );
}

/* ── The same numbers as a table, for reading exact values ──────────────── */

function TrendTable({ points, bucket, showCost }: { points: TrendPoint[]; bucket: TrendBucket; showCost: boolean }) {
  const lines = useLines();
  return (
    <details className="tr-table">
      <summary>Show as table</summary>
      <div className="table-wrap tr-table-wrap">
        <table>
          <thead>
            <tr>
              <th>{bucket === "week" ? "Week of" : "Day"}</th>
              <th className="num">Sessions</th>
              {OUTCOMES.slice(0, 2).map((o) => <th key={o.label} className="num">{o.label}</th>)}
              {lines.map((l) => <th key={l.key} className="num">{RATES[l.key].label}</th>)}
              <th className="num">Flags</th>
              {showCost && <th className="num">Cost</th>}
            </tr>
          </thead>
          <tbody>
            {[...points].reverse().map((p) => (
              <tr key={p.d}>
                <td>{bucketLabel(p.d, bucket)}</td>
                <td className="num">{p.sessions}</td>
                {OUTCOMES.slice(0, 2).map((o) => <td key={o.label} className="num">{o.count(p)}</td>)}
                {lines.map((l) => <td key={l.key} className="num">{pct(rateOf(p, l.key))}</td>)}
                <td className="num">{p.flags}</td>
                {showCost && <td className="num">{p.costUsd != null ? fmtUsd(p.costUsd) : "—"}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

function Tile({ label, info, value, sub }: { label: string; info?: ReactNode; value: string; sub?: string }) {
  return (
    <div className="stat-tile">
      <div className="st-l">{label}{info && <InfoTip>{info}</InfoTip>}</div>
      <div className="st-v">{value}</div>
      {sub && <div className="tr-sub">{sub}</div>}
    </div>
  );
}

export default function SessionTrends({ trends }: { trends: Trends }) {
  const { points, bucket, costProblem } = trends;
  const t = totalCounts(points);
  const cost = totalCost(points);
  const lines = useLines();
  const of = (key: RateKey) => {
    const r = RATES[key];
    return t[r.whole] ? `${t[r.part]} of ${t[r.whole]}` : "none checked";
  };

  return (
    <>
      <div className="stats-strip pf-kpis tr-kpis">
        <Tile label="Sessions" value={t.sessions.toLocaleString()} sub={`${t.flagged} with flags`} />
        <Tile label="Completed" value={pct(rateOf(t, "completion"))} sub={of("completion")}
          info="Share of finished sessions that completed. Sessions still live aren't counted." />
        {lines.map((l) => (
          <Tile key={l.key} label={RATES[l.key].label} value={pct(rateOf(t, l.key))} sub={of(l.key)} info={l.info} />
        ))}
      </div>

      <div className="pf-grid tr-grid">
        <section className="card pf-card">
          <div className="card-h"><span>Sessions {per(bucket)}</span><Legend items={OUTCOMES} /></div>
          <div className="card-b"><SessionsChart points={points} bucket={bucket} /></div>
        </section>
        <section className="card pf-card">
          <div className="card-h">
            <span>Cost {per(bucket)}</span>
            {cost != null && <span className="muted pf-hint">{fmtUsd(cost)} total</span>}
          </div>
          <div className="card-b">
            {cost != null || !costProblem
              ? <CostChart points={points} bucket={bucket} />
              : <div className="empty">{costProblem}</div>}
          </div>
        </section>
      </div>

      <section className="card pf-card">
        <div className="card-h">
          <span>Quality, {rollingLabel(bucket)}</span>
          <Legend line items={lines.map((l) => ({ label: RATES[l.key].label, color: l.color }))} />
        </div>
        <div className="card-b"><RatesChart points={points} bucket={bucket} /></div>
      </section>

      <TrendTable points={points} bucket={bucket} showCost={cost != null} />
    </>
  );
}
