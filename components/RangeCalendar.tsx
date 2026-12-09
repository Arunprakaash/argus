"use client";

import { useState } from "react";
import { ChevronLeftIcon, ChevronRightIcon } from "./icons";
import { addDays } from "@/lib/tz";

// A two-month calendar for picking a range of days (YYYY-MM-DD). The first
// click sets the start, the second the end; a click before the start moves it.
// Days are plain calendar days: the caller decides which timezone they mean.

export type DayRange = { from?: string; to?: string };

const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

/** "2026-12" → the 1st, shifted by `n` months. */
const shiftMonth = (month: string, n: number) => {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
};

const monthTitle = (month: string) =>
  new Date(`${month}-01T00:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "long", year: "numeric" });

const dayLabel = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric", year: "numeric" });

/** The month's days, padded with nulls so the 1st falls on its weekday. */
function monthGrid(month: string): (string | null)[] {
  const first = `${month}-01`;
  const lead = new Date(`${first}T00:00:00Z`).getUTCDay();
  const days: string[] = [];
  for (let d = first; d.startsWith(month); d = addDays(d, 1)) days.push(d);
  return [...Array<null>(lead).fill(null), ...days];
}

export default function RangeCalendar({ value, onChange, max }: {
  value: DayRange;
  onChange: (range: DayRange) => void;
  /** Last pickable day (e.g. today). */
  max?: string;
}) {
  const latest = max ?? new Date().toLocaleDateString("en-CA");
  // The right-hand month shows the end (or today); the left one is the month before.
  const [right, setRight] = useState(() => (value.to ?? value.from ?? latest).slice(0, 7));
  const [hover, setHover] = useState<string | null>(null);
  const { from, to } = value;

  function pick(day: string) {
    if (!from || to || day < from) onChange({ from: day });
    else onChange({ from, to: day });
  }

  // While choosing the end, preview the range up to the hovered day.
  const end = to ?? (from && hover && hover >= from ? hover : undefined);
  const stateOf = (day: string) => {
    if (day === from || day === to) return "edge";
    if (from && end && day > from && day < end) return to ? "in" : "preview";
    return "";
  };

  const months = [shiftMonth(right, -1), right];
  return (
    <div className="rc" onMouseLeave={() => setHover(null)}>
      <button type="button" className="rc-nav prev" aria-label="Previous month" onClick={() => setRight(shiftMonth(right, -1))}><ChevronLeftIcon size={16} /></button>
      <button type="button" className="rc-nav next" aria-label="Next month" disabled={right >= latest.slice(0, 7)} onClick={() => setRight(shiftMonth(right, 1))}><ChevronRightIcon size={16} /></button>
      {months.map((month) => (
        <div key={month} className="rc-month">
          <div className="rc-title">{monthTitle(month)}</div>
          <div className="rc-grid" role="grid" aria-label={monthTitle(month)}>
            {WEEKDAYS.map((w) => <span key={w} className="rc-wd" aria-hidden>{w}</span>)}
            {monthGrid(month).map((day, j) =>
              day === null
                ? <span key={`pad-${j}`} />
                : (
                  <button
                    key={day}
                    type="button"
                    className={`rc-day ${stateOf(day)}${day === latest ? " today" : ""}`}
                    disabled={day > latest}
                    aria-label={dayLabel(day)}
                    aria-pressed={day === from || day === to}
                    onClick={() => pick(day)}
                    onMouseEnter={() => setHover(day)}
                  >
                    {Number(day.slice(8))}
                  </button>
                ),
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
