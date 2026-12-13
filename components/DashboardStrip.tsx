"use client";

import { useState } from "react";
import Link from "next/link";
import type { CostSummary } from "@/lib/pricing";
import { fmtUsd, USAGE_TYPE_LABEL } from "@/lib/cost";
import { useAgentProfile, useTerms } from "./agent-profile-context";

function InfoIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
      <circle cx="12" cy="12" r="10" /><line x1="12" y1="16" x2="12" y2="12" /><line x1="12" y1="8" x2="12.01" y2="8" />
    </svg>
  );
}

function Tooltip({ tip, children, align = "start" }: { tip: React.ReactNode; children: React.ReactNode; align?: "start" | "end" }) {
  const [open, setOpen] = useState(false);
  return (
    <div style={{ position: "relative", display: "inline-flex" }}
      onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
      <span style={{ color: "var(--muted-2)", cursor: "default", display: "flex", alignItems: "center" }}>{children}</span>
      {open && <div className={`tip-box${align === "end" ? " tip-box-end" : ""}`}>{tip}</div>}
    </div>
  );
}

function CostTip({ cost }: { cost: CostSummary }) {
  if (cost.problem) return <div>{cost.problem}</div>;
  return (
    <div className="tip-cost">
      {cost.lines.map((l) => (
        <div className="tip-row" key={`${l.type}|${l.model}`}>
          <span>{USAGE_TYPE_LABEL[l.type] ?? l.type} · {l.model}</span>
          <span>{l.costUsd != null ? fmtUsd(l.costUsd) : "no price"}</span>
        </div>
      ))}
      <div className="tip-row tip-total"><span>Total</span><span>{fmtUsd(cost.totalUsd ?? 0)}</span></div>
      <div className="tip-note">LiveKit {cost.plan?.name} plan prices{cost.unpriced.length ? `. Models with no published price are left out.` : "."}</div>
    </div>
  );
}

function Label({ children, tip, tipAlign }: { children: string; tip?: React.ReactNode; tipAlign?: "start" | "end" }) {
  return (
    <div className="st-l" style={{ display: "flex", alignItems: "center", gap: 5, lineHeight: 1, minHeight: 17 }}>
      {children}
      {tip && <Tooltip tip={tip} align={tipAlign}><InfoIcon /></Tooltip>}
    </div>
  );
}

export default function DashboardStrip({
  total, completed, abandoned, missedQuestions, avgDuration,
  cost, responseP50, responseP90, responseHref,
}: {
  total: number; completed: number; abandoned: number; missedQuestions: number;
  avgDuration: string; cost: CostSummary;
  responseP50?: number | null; responseP90?: number | null; responseHref: string;
}) {
  const { person } = useTerms();
  const { coverage } = useAgentProfile();
  return (
    <div className="stats-strip" style={{ marginBottom: 18 }}>
      <div className="stat-tile"><Label>Total</Label><div className="st-v">{total}</div></div>
      <div className="stat-tile"><Label>Completed</Label><div className="st-v">{completed}</div></div>
      <div className="stat-tile"><Label>Abandoned</Label><div className="st-v">{abandoned}</div></div>
      {coverage && (
        <div className="stat-tile">
          <Label tip="Completed sessions where the agent never asked one of the fixed questions.">Missed questions</Label>
          <div className="st-v">{missedQuestions}</div>
        </div>
      )}
      <div className="stat-tile"><Label>Avg duration</Label><div className="st-v">{avgDuration}</div></div>
      <div className="stat-tile">
        <Label tip={<CostTip cost={cost} />} tipAlign="end">Cost</Label>
        <div className="st-v">{cost.totalUsd != null ? fmtUsd(cost.totalUsd) : "—"}</div>
        {cost.unpriced.length > 0 && <div className="st-s">Excludes {cost.unpriced.length} unpriced model{cost.unpriced.length > 1 ? "s" : ""}</div>}
      </div>
      <Link className="stat-tile stat-link" href={responseHref}>
        <Label tip={`Median time from the ${person} finishing speaking to the agent replying. Click for Analytics.`} tipAlign="end">Response time</Label>
        <div className="st-v">{responseP50 != null ? `${responseP50.toFixed(1)} s` : "—"}</div>
        {responseP90 != null && <div className="st-s">Slowest 10%: {responseP90.toFixed(1)} s</div>}
      </Link>
    </div>
  );
}
