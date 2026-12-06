"use client";

import { useTimeZone } from "./timezone";
import { CalendarIcon, ClockIcon, TimerIcon } from "./icons";
import { fmtDay, fmtDuration, fmtTimeOfDay, fmtTimeRange, fmtZone } from "@/lib/format";

/** When a session ran, as chips: date · time range (zone) · length. Times are in the reviewer's zone. */
export default function SessionWhen({ startedAt, endedAt, durationSec }: { startedAt?: string | null; endedAt?: string | null; durationSec?: number | null }) {
  const tz = useTimeZone();
  if (!startedAt) return null;
  const seconds = durationSec ?? (endedAt ? (new Date(endedAt).getTime() - new Date(startedAt).getTime()) / 1000 : null);
  return (
    <div className="meta-chips">
      <span className="meta-chip"><CalendarIcon size={13} /> {fmtDay(startedAt, tz)}</span>
      <span className="meta-chip">
        <ClockIcon size={13} />
        {endedAt ? fmtTimeRange(startedAt, endedAt, tz) : `Started ${fmtTimeOfDay(startedAt, tz)}`}
        <span className="meta-chip-dim">{fmtZone(tz, new Date(startedAt))}</span>
      </span>
      {seconds != null && <span className="meta-chip"><TimerIcon size={13} /> {fmtDuration(seconds)}</span>}
    </div>
  );
}
