"use client";

import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState, type RefObject } from "react";
import { fmtTimecode } from "@/lib/format";
import { withMoment } from "@/lib/moments";
import { NOTE_QUOTE_MAX } from "@/lib/notes";
import { PERMISSIONS } from "@/lib/permissions";
import { CommentIcon, CheckIcon, LinkIcon } from "./icons";
import { useNoteMoments } from "./note-moments";
import { useCopy } from "./use-copy";
import { useCan } from "./workspace-context";

// Select words in a transcript turn and a small bar offers to start a note on
// them (in the notes panel, at that turn's time, quoting them) or copy a link
// to that moment. Turns mark their start with data-at (see TranscriptTurn).

type Picked = { atSec: number; quote: string; left: number; top: number };

/** Gap between the selection and the bar above it. */
const BAR_GAP_PX = 8;

/** The selected words and their turn, when the selection sits inside one turn's text. */
function readSelection(container: HTMLElement): Picked | null {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || sel.rangeCount === 0) return null;
  const range = sel.getRangeAt(0);
  const textOf = (node: Node | null) => (node instanceof Element ? node : node?.parentElement)?.closest(".txt");
  const txt = textOf(range.startContainer);
  if (!txt || txt !== textOf(range.endContainer) || !container.contains(txt)) return null;
  const at = Number(txt.closest<HTMLElement>("[data-at]")?.dataset.at);
  const quote = sel.toString().replace(/\s+/g, " ").trim();
  if (!Number.isFinite(at) || !quote) return null;
  const rect = range.getBoundingClientRect();
  return { atSec: at, quote: quote.slice(0, NOTE_QUOTE_MAX), left: rect.left + rect.width / 2, top: rect.top - BAR_GAP_PX };
}

export default function TranscriptSelection({ container }: { container: RefObject<HTMLElement | null> }) {
  const canWrite = useCan(PERMISSIONS.notesWrite);
  const { startNote } = useNoteMoments();
  const pathname = usePathname();
  const { copied, copy } = useCopy();
  const [picked, setPicked] = useState<Picked | null>(null);

  const update = useCallback(() => {
    const el = container.current;
    setPicked(el ? readSelection(el) : null);
  }, [container]);

  useEffect(() => {
    // Read the selection once the pointer or keyboard is done changing it.
    const onUp = () => requestAnimationFrame(update);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPicked(null);
      else onUp();
    };
    const hide = () => setPicked(null);
    document.addEventListener("mouseup", onUp);
    document.addEventListener("keyup", onKey);
    window.addEventListener("scroll", hide, true);
    window.addEventListener("resize", hide);
    return () => {
      document.removeEventListener("mouseup", onUp);
      document.removeEventListener("keyup", onKey);
      window.removeEventListener("scroll", hide, true);
      window.removeEventListener("resize", hide);
    };
  }, [update]);

  if (!picked) return null;

  const done = () => {
    window.getSelection()?.removeAllRanges();
    setPicked(null);
  };

  return (
    <div
      className="sel-bar"
      role="toolbar"
      aria-label={`Selected words at ${fmtTimecode(picked.atSec)}`}
      style={{ left: picked.left, top: picked.top }}
      // Keep the selection while clicking the bar.
      onMouseDown={(e) => e.preventDefault()}
      onMouseUp={(e) => e.stopPropagation()}
    >
      {canWrite && (
        <button type="button" onClick={() => { startNote({ atSec: picked.atSec, quote: picked.quote }); done(); }}>
          <CommentIcon size={13} />Add note
        </button>
      )}
      <button type="button" onClick={() => copy(`${window.location.origin}${withMoment(pathname, picked.atSec)}`)}>
        {copied ? <CheckIcon size={13} /> : <LinkIcon size={13} />}{copied ? "Copied" : "Copy link"}
      </button>
    </div>
  );
}
