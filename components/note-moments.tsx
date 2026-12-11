"use client";

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";

// Notes that point at a moment of the call, shared across the session page so
// one note shows up everywhere it applies: a marker on the replay timeline, a
// badge on its transcript line, and its thread in the notes panel. Also how
// the replay and the transcript ask the notes panel to start a note.

export type NoteMoment = { id: string; atSec: number; author: string; body: string };

/** A note to start in the notes panel: at a time (null for none), maybe quoting the transcript. */
export type NoteDraft = { atSec: number | null; quote: string | null };

type Ctx = {
  moments: NoteMoment[];
  /** The notes panel publishes its open, timed notes. */
  setMoments: (m: NoteMoment[]) => void;
  /** The note being pointed at (hovered in the panel, or a badge clicked). */
  litId: string | null;
  setLit: (id: string | null) => void;
  /** Ask the panel to bring a note into view; `seq` changes on every ask. */
  focus: { id: string; seq: number } | null;
  focusNote: (id: string) => void;
  /** Ask the panel's composer to start a note; `seq` changes on every ask. */
  draft: (NoteDraft & { seq: number }) | null;
  startNote: (d: NoteDraft) => void;
};

const NoteMomentsContext = createContext<Ctx | null>(null);

export function NoteMomentsProvider({ children }: { children: ReactNode }) {
  const [moments, setMoments] = useState<NoteMoment[]>([]);
  const [litId, setLit] = useState<string | null>(null);
  const [focus, setFocus] = useState<Ctx["focus"]>(null);
  const [draft, setDraft] = useState<Ctx["draft"]>(null);

  const focusNote = useCallback((id: string) => setFocus((f) => ({ id, seq: (f?.seq ?? 0) + 1 })), []);
  const startNote = useCallback((d: NoteDraft) => setDraft((p) => ({ ...d, seq: (p?.seq ?? 0) + 1 })), []);

  const value = useMemo(
    () => ({ moments, setMoments, litId, setLit, focus, focusNote, draft, startNote }),
    [moments, litId, focus, focusNote, draft, startNote],
  );
  return <NoteMomentsContext.Provider value={value}>{children}</NoteMomentsContext.Provider>;
}

const NONE: Ctx = {
  moments: [], setMoments: () => {}, litId: null, setLit: () => {},
  focus: null, focusNote: () => {}, draft: null, startNote: () => {},
};

/** The session's note moments. Outside a session page: none, and every action does nothing. */
export function useNoteMoments(): Ctx {
  return useContext(NoteMomentsContext) ?? NONE;
}

/** Note ids per transcript item, given where each moment falls. */
export function notesByItem(moments: NoteMoment[], keyAt: (sec: number) => string | null): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const m of moments) {
    const key = keyAt(m.atSec);
    if (key) out.set(key, [...(out.get(key) ?? []), m.id]);
  }
  return out;
}
