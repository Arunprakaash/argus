"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, type ReactNode } from "react";

// The session page's playback, shared between the transcript (which owns it)
// and everything that points at a moment: notes pinned to a time and ?t= links.
//
// Whichever transcript is on the page registers a handle: the replay seeks its
// video; the plain transcript (no recording) scrolls to the turn at that time.
// A seek asked for before the handle exists (a ?t= link on load) waits for it.

export type Player = {
  /** Jump to a moment (seconds from the call's start). */
  seek: (sec: number) => void;
  /** Where playback is now, or null when there's no recording to read it from. */
  time: () => number | null;
};

type Ctx = Player & { register: (h: Player | null) => void };

const PlayerContext = createContext<Ctx | null>(null);

export function PlayerProvider({ onReveal, children }: { onReveal: () => void; children: ReactNode }) {
  const handle = useRef<Player | null>(null);
  const pending = useRef<number | null>(null);

  const register = useCallback((h: Player | null) => {
    handle.current = h;
    if (h && pending.current !== null) {
      h.seek(pending.current);
      pending.current = null;
    }
  }, []);

  const seek = useCallback((sec: number) => {
    onReveal();
    if (handle.current) handle.current.seek(sec);
    else pending.current = sec;
  }, [onReveal]);

  const time = useCallback(() => handle.current?.time() ?? null, []);

  const value = useMemo(() => ({ register, seek, time }), [register, seek, time]);
  return <PlayerContext.Provider value={value}>{children}</PlayerContext.Provider>;
}

/** Seek and read the session's playback. Outside a session page, both do nothing. */
export function usePlayer(): Player {
  return useContext(PlayerContext) ?? NO_PLAYER;
}

/** Register the transcript that owns playback, for as long as it's mounted. */
export function usePlayerHandle(handle: Player) {
  const ctx = useContext(PlayerContext);
  const latest = useRef(handle);
  latest.current = handle;
  useEffect(() => {
    if (!ctx) return;
    // Registered once; forwards to the latest closures through the ref.
    ctx.register({ seek: (sec) => latest.current.seek(sec), time: () => latest.current.time() });
    return () => ctx.register(null);
  }, [ctx]);
}

const NO_PLAYER: Player = { seek: () => {}, time: () => null };
