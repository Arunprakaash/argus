"use client";
import { usePathname } from "next/navigation";
import type { HTMLAttributes, Ref } from "react";
import { fmtDate, fmtTimecode } from "@/lib/format";
import { withMoment } from "@/lib/moments";
import type { TurnRow } from "@/lib/transcript-timeline";
import { useTimeZone } from "./timezone";
import { useTerms } from "./agent-profile-context";
import { ResponseChip } from "./ResponseTimePanel";
import { CommentIcon, CheckIcon, LinkIcon } from "./icons";
import { useNoteMoments } from "./note-moments";
import { useCopy } from "./use-copy";
import type { Reply } from "@/lib/response-time";

/** Where in the call something happened (m:ss from the call start); the full date is the tooltip. */
export function CallTime({ iso, startMs }: { iso: string; startMs: number }) {
  const tz = useTimeZone();
  return (
    <span className="ts call-time" title={fmtDate(iso, tz)}>
      {fmtTimecode((new Date(iso).getTime() - startMs) / 1000)}
    </span>
  );
}

/** Copies a link that opens this session at `sec`. */
export function MomentLinkButton({ sec }: { sec: number }) {
  const pathname = usePathname();
  const { copied, copy } = useCopy();
  const label = copied ? "Link copied" : `Copy link to ${fmtTimecode(sec)}`;
  return (
    <button
      type="button"
      className="moment-link"
      title={label}
      aria-label={label}
      onClick={(e) => { e.stopPropagation(); copy(`${window.location.origin}${withMoment(pathname, sec)}`); }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      {copied ? <CheckIcon size={13} /> : <LinkIcon size={13} />}
    </button>
  );
}

/** How many notes point at this turn; opens the first in the notes panel. */
function NoteBadge({ ids }: { ids: string[] }) {
  const { focusNote, setLit } = useNoteMoments();
  const label = `${ids.length} note${ids.length === 1 ? "" : "s"} here`;
  return (
    <button
      type="button"
      className="turn-notes"
      title={label}
      aria-label={label}
      onClick={(e) => { e.stopPropagation(); focusNote(ids[0]); }}
      onMouseEnter={() => setLit(ids[0])}
      onMouseLeave={() => setLit(null)}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <CommentIcon size={11} />{ids.length}
    </button>
  );
}

/**
 * One transcript turn: a small speaker label line, then the words. Used by the
 * session view and the replay. `atSec` (when the turn starts) adds a copy-link
 * button and lets a selection of its words start a note there; `noteIds` are
 * the notes pointing at it.
 */
export default function TranscriptTurn({
  turn, startMs, atSec, reply, noteIds, className = "", ref, ...rest
}: {
  turn: TurnRow;
  startMs: number;
  atSec?: number;
  reply?: Reply;
  noteIds?: string[];
  ref?: Ref<HTMLDivElement>;
} & HTMLAttributes<HTMLDivElement>) {
  const { Person } = useTerms();
  const { litId } = useNoteMoments();
  const lit = !!litId && !!noteIds?.includes(litId);
  return (
    <div
      ref={ref}
      className={`turn ${turn.role}${turn.interrupted ? " interrupted" : ""}${lit ? " lit" : ""} ${className}`.trim()}
      data-at={atSec}
      {...rest}
    >
      <div className="turn-head">
        <span className="turn-role">{turn.role === "assistant" ? "Agent" : Person}</span>
        {reply && <ResponseChip reply={reply} />}
        {turn.interrupted && <span className="turn-flag">Interrupted</span>}
        {noteIds && noteIds.length > 0 && <NoteBadge ids={noteIds} />}
        {atSec !== undefined && <MomentLinkButton sec={atSec} />}
        <CallTime iso={turn.ts} startMs={startMs} />
      </div>
      <div className="txt">{turn.text}</div>
    </div>
  );
}
