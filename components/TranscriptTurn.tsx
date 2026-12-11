"use client";
import type { HTMLAttributes, Ref } from "react";
import { fmtDate, fmtTimecode } from "@/lib/format";
import { useTimeZone } from "./timezone";
import { useTerms } from "./agent-profile-context";
import { ResponseChip } from "./ResponseTimePanel";
import type { Reply } from "@/lib/response-time";

export type Turn = { id: string; role: string; text: string; ts: string; interrupted?: boolean };

/** Where in the call something happened (m:ss from the call start); the full date is the tooltip. */
export function CallTime({ iso, startMs }: { iso: string; startMs: number }) {
  const tz = useTimeZone();
  return (
    <span className="ts call-time" title={fmtDate(iso, tz)}>
      {fmtTimecode((new Date(iso).getTime() - startMs) / 1000)}
    </span>
  );
}

/** One transcript turn: a small speaker label line, then the words. Used by the session view and the replay. */
export default function TranscriptTurn({
  turn, startMs, reply, className = "", ref, ...rest
}: {
  turn: Turn;
  startMs: number;
  reply?: Reply;
  ref?: Ref<HTMLDivElement>;
} & HTMLAttributes<HTMLDivElement>) {
  const { Person } = useTerms();
  return (
    <div ref={ref} className={`turn ${turn.role}${turn.interrupted ? " interrupted" : ""} ${className}`.trim()} {...rest}>
      <div className="turn-head">
        <span className="turn-role">{turn.role === "assistant" ? "Agent" : Person}</span>
        {reply && <ResponseChip reply={reply} />}
        {turn.interrupted && <span className="turn-flag">Interrupted</span>}
        <CallTime iso={turn.ts} startMs={startMs} />
      </div>
      <div className="txt">{turn.text}</div>
    </div>
  );
}
