"use client";

import { useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { CalendarIcon } from "./icons";
import { usePopover } from "./use-popover";
import { PERIOD_LABELS, customDays, fmtDays, isPeriod, type Period } from "@/lib/tz";

const PRESETS = Object.entries(PERIOD_LABELS) as [Period, string][];

/** Today as YYYY-MM-DD in the browser's zone (the same zone the server filters in). */
const localToday = () => new Date().toLocaleDateString("en-CA");

/**
 * The date filter every dashboard page shares: preset periods plus a custom
 * range of local days. State lives in the URL (period, or from/to), so pages
 * read it on the server with rangeFilter() from lib/tz.
 */
export default function DateRangeFilter({ defaultPeriod, align = "left", navigate }: {
  /** The period shown when the URL has none (kept out of the URL). */
  defaultPeriod: Period;
  /** Which edge the custom-range panel lines up with. */
  align?: "left" | "right";
  /** Custom navigation, e.g. inside a transition; defaults to router.push. */
  navigate?: (href: string) => void;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const { open, setOpen, ref } = usePopover();
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");

  const days = customDays({ from: params.get("from") ?? undefined, to: params.get("to") ?? undefined });
  const raw = params.get("period");
  const period = isPeriod(raw) ? raw : defaultPeriod;

  function go(set: (q: URLSearchParams) => void) {
    const q = new URLSearchParams(params.toString());
    for (const k of ["period", "from", "to", "page"]) q.delete(k);
    set(q);
    const href = q.size ? `${pathname}?${q}` : pathname;
    if (navigate) navigate(href);
    else router.push(href);
  }

  const pickPeriod = (p: Period) => go((q) => { if (p !== defaultPeriod) q.set("period", p); });

  function toggleCustom() {
    if (open) return setOpen(false);
    setFrom(days?.from ?? "");
    setTo(days?.to ?? "");
    setOpen(true);
  }

  function apply(e: React.FormEvent) {
    e.preventDefault();
    setOpen(false);
    go((q) => {
      if (from) q.set("from", from);
      if (to) q.set("to", to);
    });
  }

  function clear() {
    setOpen(false);
    pickPeriod(defaultPeriod);
  }

  const today = open ? localToday() : "";

  return (
    <div className="dr" ref={ref}>
      <div className="filter-group">
        <div className="filter-pills">
          {PRESETS.map(([value, label]) => (
            <button key={value} type="button" className={`pill${!days && period === value ? " active" : ""}`} onClick={() => pickPeriod(value)}>
              {label}
            </button>
          ))}
          <button
            type="button"
            className={`pill dr-custom${days ? " active" : ""}`}
            aria-haspopup="dialog"
            aria-expanded={open}
            onClick={toggleCustom}
          >
            <CalendarIcon size={14} />
            {days ? fmtDays(days) : "Custom"}
          </button>
        </div>
      </div>

      {open && (
        <form className={`pop dr-pop ${align}`} role="dialog" aria-label="Custom date range" onSubmit={apply}>
          <div className="dr-fields">
            <label className="field-group">
              <span className="field-label">From</span>
              <input className="inp" type="date" value={from} max={to || today} onChange={(e) => setFrom(e.target.value)} autoFocus />
            </label>
            <label className="field-group">
              <span className="field-label">To</span>
              <input className="inp" type="date" value={to} min={from || undefined} max={today} onChange={(e) => setTo(e.target.value)} />
            </label>
          </div>
          <p className="field-hint">Whole days in your timezone. Leave one side empty for an open range.</p>
          <div className="dr-actions">
            {days && <button type="button" className="btn" onClick={clear}>Clear</button>}
            <button type="submit" className="btn btn-primary" disabled={!from && !to}>Apply</button>
          </div>
        </form>
      )}
    </div>
  );
}
