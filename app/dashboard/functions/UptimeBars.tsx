"use client";

import { useState } from "react";
import { dayLevel, LEVEL_TEXT, type DayRuns } from "./uptime";

/** Never round a rate with failures up to 100%. */
const fmtRate = (ok: number, runs: number) => `${Math.floor((ok / runs) * 1000) / 10}%`;

const fmtDay = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" });

/** Status-page strip: one bar per day, oldest left, today right. */
export default function UptimeBars({ days, label }: { days: DayRuns[]; label: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const ok = days.reduce((n, d) => n + d.ok, 0);
  const runs = days.reduce((n, d) => n + d.ok + d.failed, 0);
  const rate = runs ? fmtRate(ok, runs) : null;
  const h = hover === null ? null : days[hover];
  const edge = hover === null ? "" : hover < days.length * 0.15 ? " left" : hover > days.length * 0.85 ? " right" : "";

  return (
    <div className="up">
      <div
        className="up-bars"
        role="img"
        aria-label={`${label}: ${rate ? `${rate} success` : "no runs"} over the last ${days.length} days`}
        onMouseLeave={() => setHover(null)}
      >
        {days.map((d, i) => (
          <i key={d.date} className={`up-d ${dayLevel(d)}${hover === i ? " on" : ""}`} onMouseEnter={() => setHover(i)} />
        ))}
        {h && (
          <div className={`up-tip${edge}`} style={{ left: `${((hover! + 0.5) / days.length) * 100}%` }}>
            <b>{fmtDay(h.date)}</b>
            <span><i className={`up-sw ${dayLevel(h)}`} />{LEVEL_TEXT[dayLevel(h)]}</span>
            {h.ok + h.failed > 0 && <span className="up-tip-n">{h.ok} done{h.failed ? ` · ${h.failed} failed` : ""}</span>}
          </div>
        )}
      </div>
      <div className="up-axis">
        <span>{days.length} days ago</span>
        <i />
        <span className="up-rate">{rate ? `${rate} success` : "No runs"}</span>
        <i />
        <span>Today</span>
      </div>
    </div>
  );
}
