"use client";
import { useMemo, useRef, useState } from "react";
import {
  activeKeyAtTime, anchorMs, itemKey, itemStartSec, mergeTranscript,
  type ToolEventRow, type TurnRow,
} from "@/lib/transcript-timeline";
import type { Reply } from "@/lib/response-time";
import { notesByItem, useNoteMoments } from "./note-moments";
import { usePlayerHandle } from "./player";
import ToolCallRow from "./ToolCallRow";
import TranscriptSelection from "./TranscriptSelection";
import TranscriptTurn from "./TranscriptTurn";

/**
 * The transcript of a session without a recording. A moment (a ?t= link or a
 * pinned note) scrolls to the turn at that time and marks it. Selecting words
 * starts a note at their turn.
 */
export default function PlainTranscript({ transcript, toolEvents, replyByTurn, startedAt }: {
  transcript: TurnRow[];
  toolEvents: ToolEventRow[];
  replyByTurn?: Map<string, Reply>;
  startedAt: string | null;
}) {
  const merged = useMemo(() => mergeTranscript(transcript, toolEvents), [transcript, toolEvents]);
  const anchor = useMemo(() => anchorMs(startedAt, merged), [startedAt, merged]);
  const rows = useRef(new Map<string, HTMLDivElement>());
  const container = useRef<HTMLDivElement>(null);
  const [marked, setMarked] = useState<string | null>(null);
  const { moments } = useNoteMoments();
  const notesAt = useMemo(() => notesByItem(moments, (sec) => activeKeyAtTime(merged, anchor, sec)), [moments, merged, anchor]);

  usePlayerHandle({
    seek: (sec) => {
      const key = activeKeyAtTime(merged, anchor, sec);
      setMarked(key);
      if (key) rows.current.get(key)?.scrollIntoView({ block: "center", behavior: "smooth" });
    },
    time: () => null,
    pause: () => {},
  });

  if (merged.length === 0) return <div className="empty">No transcript.</div>;

  const rowRef = (key: string) => (el: HTMLDivElement | null) => { if (el) rows.current.set(key, el); else rows.current.delete(key); };

  return (
    <div className="transcript" ref={container}>
      <TranscriptSelection container={container} />
      {merged.map((item, i) => {
        const key = itemKey(item);
        return item._kind === "turn" ? (
          <TranscriptTurn
            key={key}
            ref={rowRef(key)}
            turn={item}
            startMs={anchor}
            atSec={itemStartSec(merged, i, anchor)}
            reply={replyByTurn?.get(item.id)}
            noteIds={notesAt.get(key)}
            className={marked === key ? "active" : ""}
          />
        ) : (
          <div key={key} ref={rowRef(key)}>
            <ToolCallRow item={item} startMs={anchor} active={marked === key} />
          </div>
        );
      })}
    </div>
  );
}
