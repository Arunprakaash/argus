"use client";

import { useCallback, useRef, useState, type ReactNode } from "react";

export type TipRow = { label: string; value: string; color?: string };
export type TipContent = { title: string; rows?: TipRow[]; total?: TipRow; note?: ReactNode };

/** One floating tooltip per chart; follows the pointer and stays on screen. */
export function useChartTip() {
  const [tip, setTip] = useState<{ x: number; y: number; c: TipContent } | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  const show = useCallback((ev: { clientX: number; clientY: number }, c: TipContent) => {
    setTip({ x: ev.clientX, y: ev.clientY, c });
  }, []);
  const hide = useCallback(() => setTip(null), []);

  let left = 0, top = 0;
  if (tip) {
    const w = ref.current?.offsetWidth ?? 240, h = ref.current?.offsetHeight ?? 120;
    const vw = typeof window !== "undefined" ? window.innerWidth : 1200;
    const vh = typeof window !== "undefined" ? window.innerHeight : 800;
    left = tip.x + 14 + w > vw - 8 ? tip.x - w - 14 : tip.x + 14;
    top = tip.y + 14 + h > vh - 8 ? tip.y - h - 14 : tip.y + 14;
  }

  const node = tip ? (
    <div ref={ref} className="chart-tip" style={{ left, top }} role="tooltip">
      <div className="ct-h">{tip.c.title}</div>
      {tip.c.rows?.map((r) => (
        <div className="ct-r" key={r.label}>
          <span className="ct-k">{r.color && <i style={{ borderTopColor: r.color }} />}{r.label}</span>
          <b>{r.value}</b>
        </div>
      ))}
      {tip.c.total && (
        <div className="ct-r ct-tot"><span className="ct-k">{tip.c.total.label}</span><b>{tip.c.total.value}</b></div>
      )}
      {tip.c.note && <div className="ct-note">{tip.c.note}</div>}
    </div>
  ) : null;

  return { show, hide, node };
}

/** Small ⓘ that explains a metric on hover/focus, so the page itself stays label-only. */
export function InfoTip({ children, align = "start" }: { children: ReactNode; align?: "start" | "end" }) {
  const [open, setOpen] = useState(false);
  return (
    <span
      className="info-tip"
      tabIndex={0}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
      aria-label="More info"
    >
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <circle cx="12" cy="12" r="10" /><line x1="12" y1="16" x2="12" y2="12" /><line x1="12" y1="8" x2="12.01" y2="8" />
      </svg>
      {open && <span className={`tip-box info-tip-box${align === "end" ? " tip-box-end" : ""}`} role="tooltip">{children}</span>}
    </span>
  );
}
