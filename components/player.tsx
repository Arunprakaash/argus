"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useSyncExternalStore, type ReactNode } from "react";

// The session page's playback, shared between the transcript (which owns it)
// and everything that points at a moment: notes, ?t= links, the note composer.
//
// Whichever transcript is on the page registers a handle: the replay seeks its
// video; the plain transcript (no recording) scrolls to the turn at that time.
// A seek asked for before the handle exists (a ?t= link on load) waits for it.
// The replay also publishes where playback is, for anything that shows it live.

export type Player = {
  /** Jump to a moment (seconds from the call's start). */
  seek: (sec: number) => void;
  /** Where playback is now, or null when there's no recording to read it from. */
  time: () => number | null;
  /** Stop playback (e.g. while someone writes a note). */
  pause: () => void;
};

type Ctx = Player & {
  register: (h: Player | null) => void;
  /** Called by the replay as it plays; null when there is no recording. */
  publishTime: (sec: number | null) => void;
  subscribeTime: (listener: () => void) => () => void;
  readTime: () => number | null;
};

const PlayerContext = createContext<Ctx | null>(null);

export function PlayerProvider({ onReveal, children }: { onReveal: () => void; children: ReactNode }) {
  const handle = useRef<Player | null>(null);
  const pending = useRef<number | null>(null);
  const liveTime = useRef<number | null>(null);
  const listeners = useRef(new Set<() => void>());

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
  const pause = useCallback(() => handle.current?.pause(), []);

  const publishTime = useCallback((sec: number | null) => {
    if (sec === liveTime.current) return;
    liveTime.current = sec;
    listeners.current.forEach((l) => l());
  }, []);
  const subscribeTime = useCallback((listener: () => void) => {
    listeners.current.add(listener);
    return () => { listeners.current.delete(listener); };
  }, []);
  const readTime = useCallback(() => liveTime.current, []);

  const value = useMemo(
    () => ({ register, seek, time, pause, publishTime, subscribeTime, readTime }),
    [register, seek, time, pause, publishTime, subscribeTime, readTime],
  );
  return <PlayerContext.Provider value={value}>{children}</PlayerContext.Provider>;
}

/** Seek, pause and read the session's playback. Outside a session page, all do nothing. */
export function usePlayer(): Player {
  return useContext(PlayerContext) ?? NO_PLAYER;
}

/** Where the replay is, re-rendering as it plays (whole seconds). Null without a recording. */
export function usePlaybackTime(): number | null {
  const ctx = useContext(PlayerContext);
  return useSyncExternalStore(
    ctx?.subscribeTime ?? noSubscribe,
    () => wholeSeconds(ctx?.readTime() ?? null),
    () => null,
  );
}

/** Register the transcript that owns playback, for as long as it's mounted. */
export function usePlayerHandle(handle: Player) {
  const ctx = useContext(PlayerContext);
  const latest = useRef(handle);
  latest.current = handle;
  useEffect(() => {
    if (!ctx) return;
    // Registered once; forwards to the latest closures through the ref.
    ctx.register({
      seek: (sec) => latest.current.seek(sec),
      time: () => latest.current.time(),
      pause: () => latest.current.pause(),
    });
    return () => ctx.register(null);
  }, [ctx]);
}

/** The replay's way to publish playback time. */
export function usePublishTime(): (sec: number | null) => void {
  return useContext(PlayerContext)?.publishTime ?? noop;
}

const wholeSeconds = (sec: number | null) => (sec === null ? null : Math.floor(sec));
const noop = () => {};
const noSubscribe = () => noop;
const NO_PLAYER: Player = { seek: noop, time: () => null, pause: noop };
