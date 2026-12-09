"use client";

import { useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { CalendarIcon } from "./icons";
import { usePopover } from "./use-popover";
import RangeCalendar, { type DayRange } from "./RangeCalendar";
import { PERIOD_LABELS, customDays, fmtDays, isPeriod, type Period } from "@/lib/tz";

const PRESETS = Object.entries(PERIOD_LABELS) as [Period, string][];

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
  const [draft, setDraft] = useState<DayRange>({});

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
    setDraft(days ?? {});
    setOpen(true);
  }

  function apply(e: React.FormEvent) {
    e.preventDefault();
    setOpen(false);
    go((q) => {
      if (draft.from) q.set("from", draft.from);
      if (draft.to) q.set("to", draft.to);
    });
  }

  function clear() {
    setOpen(false);
    pickPeriod(defaultPeriod);
  }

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
          <RangeCalendar value={draft} onChange={setDraft} />
          <div className="dr-foot">
            <span className="dr-sum">
              <b>{draft.from ? fmtDays(draft) : "Pick a start day"}</b>
              <small>{draft.from && !draft.to ? "Pick an end day, or apply as is" : "Days in your timezone"}</small>
            </span>
            <div className="dr-actions">
              {days && <button type="button" className="btn" onClick={clear}>Clear</button>}
              <button type="submit" className="btn btn-primary" disabled={!draft.from}>Apply</button>
            </div>
          </div>
        </form>
      )}
    </div>
  );
}
