"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { fmtTimecode, titleCase } from "@/lib/format";
import { flagTypeFor, toolLabel, type AgentProfile } from "@/lib/agent-profile";
import { useAgentProfile, useToolLabel, useTerms } from "./agent-profile-context";
import TranscriptSelection from "./TranscriptSelection";
import TranscriptTurn from "./TranscriptTurn";
import { notesByItem, useNoteMoments, type NoteMoment } from "./note-moments";
import ToolCallRow from "./ToolCallRow";
import { usePlayerHandle, usePublishTime } from "./player";
import { useCan } from "./workspace-context";
import { PERMISSIONS } from "@/lib/permissions";
import { ChatIcon } from "./icons";
import {
  activeKeyAtTime, anchorMs, itemKey, itemStartSec, mergeTranscript, offsetSec,
  type MergedItem, type ToolEventRow, type TurnItem, type TurnRow,
} from "@/lib/transcript-timeline";
import type { Reply } from "@/lib/response-time";

type BBox = { x1: number; y1: number; x2: number; y2: number };
type VisionDevice = { class?: string; confidence?: number; box?: BBox };
type VisionFace = { confidence?: number; box?: BBox };
type ReplayFlag = {
  id: string | number;
  type: string;
  ts: string;
  data?: {
    devices?: VisionDevice[];
    faces?: VisionFace[];
    elapsed_interview_seconds?: number;
    frame_width?: number;
    frame_height?: number;
  } | null;
};
type TimelineMarker = { id: string; label: string; ts: string; vision?: boolean };
type OverlayBox = {
  key: string;
  kind: "device" | "face";
  label: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
};

const BOX_LEAD_SEC = 0.25;
const BOX_HOLD_SEC = 3;

function scrollRowToTop(container: HTMLDivElement, row: HTMLElement) {
  const top = row.getBoundingClientRect().top - container.getBoundingClientRect().top + container.scrollTop;
  container.scrollTo({ top, behavior: "smooth" });
}

function safePlay(video: HTMLVideoElement) {
  void video.play().catch((err: unknown) => {
    if (err instanceof DOMException && err.name === "AbortError") return;
  });
}

function seekVideo(video: HTMLVideoElement, sec: number, playAfter: boolean) {
  if (!playAfter) {
    video.currentTime = sec;
    return;
  }
  video.addEventListener(
    "seeked",
    () => { safePlay(video); },
    { once: true },
  );
  video.currentTime = sec;
}

function timelineDuration(
  videoDuration: number,
  durationSec: number | null | undefined,
  markers: TimelineMarker[],
  anchor: number,
): number {
  if (videoDuration > 0) return videoDuration;
  if (durationSec && durationSec > 0) return durationSec;
  if (markers.length === 0) return 0;
  return Math.max(...markers.map((m) => offsetSec(m.ts, anchor)));
}

function flagOffsetSec(flag: ReplayFlag, anchor: number): number {
  const elapsed = flag.data?.elapsed_interview_seconds;
  if (typeof elapsed === "number" && Number.isFinite(elapsed) && elapsed >= 0) return elapsed;
  return offsetSec(flag.ts, anchor);
}

function isValidBox(box: BBox | undefined): box is BBox {
  if (!box) return false;
  const { x1, y1, x2, y2 } = box;
  return [x1, y1, x2, y2].every((n) => typeof n === "number" && Number.isFinite(n))
    && x2 > x1 && y2 > y1;
}

function deviceLabel(device: VisionDevice): string {
  const cls = (device.class ?? "device").replace(/_/g, " ");
  const conf = typeof device.confidence === "number"
    ? ` ${Math.round(device.confidence * 100)}%`
    : "";
  return `${titleCase(cls)}${conf}`;
}

function boxesAtTime(flags: ReplayFlag[], anchor: number, playbackSec: number): OverlayBox[] {
  const out: OverlayBox[] = [];
  for (const flag of flags) {
    if (!flag.type.startsWith("vision_")) continue;
    const offset = flagOffsetSec(flag, anchor);
    if (playbackSec < offset - BOX_LEAD_SEC || playbackSec > offset + BOX_HOLD_SEC) continue;

    const devices = flag.data?.devices ?? [];
    devices.forEach((device, i) => {
      if (!isValidBox(device.box)) return;
      out.push({
        key: `${flag.id}-d-${i}`,
        kind: "device",
        label: deviceLabel(device),
        ...device.box,
      });
    });

    const faces = flag.data?.faces ?? [];
    faces.forEach((face, i) => {
      if (!isValidBox(face.box)) return;
      const conf = typeof face.confidence === "number"
        ? ` ${Math.round(face.confidence * 100)}%`
        : "";
      out.push({
        key: `${flag.id}-f-${i}`,
        kind: "face",
        label: `Face${conf}`,
        ...face.box,
      });
    });
  }
  return out;
}

function videoContentRect(video: HTMLVideoElement): { left: number; top: number; width: number; height: number } {
  const { videoWidth: vw, videoHeight: vh, clientWidth: ew, clientHeight: eh } = video;
  if (!vw || !vh || !ew || !eh) return { left: 0, top: 0, width: ew, height: eh };
  const scale = Math.min(ew / vw, eh / vh);
  const width = vw * scale;
  const height = vh * scale;
  return {
    left: (ew - width) / 2,
    top: (eh - height) / 2,
    width,
    height,
  };
}

function VisionBboxOverlay({
  videoRef,
  boxes,
}: {
  videoRef: RefObject<HTMLVideoElement | null>;
  boxes: OverlayBox[];
}) {
  const [rect, setRect] = useState({ left: 0, top: 0, width: 0, height: 0 });

  const measure = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    setRect(videoContentRect(video));
  }, [videoRef]);

  useEffect(() => {
    measure();
    const video = videoRef.current;
    if (!video) return;
    const ro = new ResizeObserver(measure);
    ro.observe(video);
    video.addEventListener("loadedmetadata", measure);
    document.addEventListener("fullscreenchange", measure);
    return () => {
      ro.disconnect();
      video.removeEventListener("loadedmetadata", measure);
      document.removeEventListener("fullscreenchange", measure);
    };
  }, [measure, videoRef]);

  if (boxes.length === 0 || rect.width <= 0 || rect.height <= 0) return null;

  return (
    <div className="replay-bbox-layer" aria-hidden>
      <div
        className="replay-bbox-frame"
        style={{ left: rect.left, top: rect.top, width: rect.width, height: rect.height }}
      >
        {boxes.map((box) => (
          <div
            key={box.key}
            className={`replay-bbox replay-bbox-${box.kind}`}
            style={{
              left: `${box.x1 * 100}%`,
              top: `${box.y1 * 100}%`,
              width: `${(box.x2 - box.x1) * 100}%`,
              height: `${(box.y2 - box.y1) * 100}%`,
            }}
          >
            <span className="replay-bbox-label">{box.label}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function buildTimelineMarkers(flags: ReplayFlag[], merged: MergedItem[], profile: AgentProfile): TimelineMarker[] {
  const markers: TimelineMarker[] = flags.map((f) => ({
    id: `flag-${f.id}`,
    label: titleCase(f.type),
    ts: f.ts,
    vision: f.type.startsWith("vision_"),
  }));

  for (const item of merged) {
    if (item._kind !== "tool") continue;
    const flagType = flagTypeFor(profile, item.name);
    if (flagType && flags.some((f) => f.type === flagType && f.ts === item.ts)) continue;
    markers.push({
      id: itemKey(item),
      label: toolLabel(profile, item.name),
      ts: item.ts,
    });
  }

  return markers.sort((a, b) => new Date(a.ts).getTime() - new Date(b.ts).getTime());
}

function activeMarkerIdAtTime(markers: TimelineMarker[], anchor: number, currentSec: number): string | null {
  let active: string | null = null;
  for (const marker of markers) {
    if (offsetSec(marker.ts, anchor) <= currentSec) active = marker.id;
    else break;
  }
  return active;
}

const PLAYBACK_SPEEDS = [0.75, 1, 1.25, 1.5, 2] as const;
/** Press this key (outside a text field) to start a note at the playhead. */
const NOTE_SHORTCUT = "n";

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
/** Treat the signed video link as expired this long before it really is. */
const URL_EXPIRY_MARGIN_SEC = 30;
/** Gap kept between the options menu and the window edge. */
const MENU_EDGE_GAP_PX = 8;

function ReplayControls({
  videoRef,
  shellRef,
  downloadHref,
  isPlaying,
  onTogglePlay,
  playbackSec,
  duration,
  playbackRate,
  onPlaybackRate,
  onAddNote,
}: {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  shellRef: React.RefObject<HTMLDivElement | null>;
  /** Saves the recording as a file (the API redirects to an attachment link). */
  downloadHref: string;
  isPlaying: boolean;
  onTogglePlay: () => void;
  playbackSec: number;
  duration: number;
  playbackRate: number;
  onPlaybackRate: (rate: number) => void;
  /** Start a note at the playhead; absent for people who can't write notes. */
  onAddNote?: () => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  // Opens upward when the panel would run past the bottom of the window.
  const [menuUp, setMenuUp] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [pipSupported, setPipSupported] = useState(false);
  const [fsSupported, setFsSupported] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setPipSupported(document.pictureInPictureEnabled);
    setFsSupported(document.fullscreenEnabled);
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    function close(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setMenuOpen(false);
    }
    document.addEventListener("click", close);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("click", close);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  // Measure before paint, so the panel never flashes in the wrong place.
  useLayoutEffect(() => {
    if (!menuOpen) { setMenuUp(false); return; }
    const trigger = menuRef.current?.getBoundingClientRect();
    const panel = panelRef.current;
    if (!trigger || !panel) return;
    const below = window.innerHeight - trigger.bottom - MENU_EDGE_GAP_PX;
    const above = trigger.top - MENU_EDGE_GAP_PX;
    setMenuUp(panel.offsetHeight > below && above > below);
  }, [menuOpen]);

  useEffect(() => {
    function onFullscreenChange() {
      setIsFullscreen(document.fullscreenElement === shellRef.current);
    }
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () => document.removeEventListener("fullscreenchange", onFullscreenChange);
  }, [shellRef]);

  const togglePiP = async () => {
    const video = videoRef.current;
    if (!video || !pipSupported) return;
    try {
      if (document.pictureInPictureElement === video) await document.exitPictureInPicture();
      else await video.requestPictureInPicture();
    } catch {
      /* user dismissed or unsupported */
    }
    setMenuOpen(false);
  };

  const toggleFullscreen = async () => {
    const shell = shellRef.current;
    if (!shell || !fsSupported) return;
    try {
      if (document.fullscreenElement === shell) await document.exitFullscreen();
      else await shell.requestFullscreen();
    } catch {
      /* user dismissed or unsupported */
    }
  };

  return (
    <div className="replay-controls">
      <button
        type="button"
        className="icon-btn replay-play-btn"
        onClick={onTogglePlay}
        aria-label={isPlaying ? "Pause" : "Play"}
      >
        {isPlaying ? (
          <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
            <rect x="6" y="5" width="4" height="14" rx="1" />
            <rect x="14" y="5" width="4" height="14" rx="1" />
          </svg>
        ) : (
          <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
            <path d="M8 5.14v13.72L19 12 8 5.14z" />
          </svg>
        )}
      </button>
      <span className="replay-controls-time mono">
        {fmtTimecode(playbackSec)}{duration > 0 ? ` / ${fmtTimecode(duration)}` : ""}
      </span>
      <div className="replay-controls-spacer" />
      {onAddNote && (
        <button
          type="button"
          className="replay-add-note"
          onClick={onAddNote}
          title={`Add a note at ${fmtTimecode(playbackSec)} (${NOTE_SHORTCUT.toUpperCase()})`}
        >
          <ChatIcon size={13} />Note at <span className="replay-add-note-time">{fmtTimecode(playbackSec)}</span>
          <kbd>{NOTE_SHORTCUT.toUpperCase()}</kbd>
        </button>
      )}
      {fsSupported && (
        <button
          type="button"
          className="icon-btn"
          onClick={() => { void toggleFullscreen(); }}
          aria-label={isFullscreen ? "Exit full screen" : "Full screen"}
        >
          {isFullscreen ? (
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M8 3v3a2 2 0 0 1-2 2H3" />
              <path d="M21 8h-3a2 2 0 0 1-2-2V3" />
              <path d="M3 16h3a2 2 0 0 1 2 2v3" />
              <path d="M16 21v-3a2 2 0 0 1 2-2h3" />
            </svg>
          ) : (
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M8 3H5a2 2 0 0 0-2 2v3" />
              <path d="M21 8V5a2 2 0 0 0-2-2h-3" />
              <path d="M3 16v3a2 2 0 0 0 2 2h3" />
              <path d="M16 21h3a2 2 0 0 0 2-2v-3" />
            </svg>
          )}
        </button>
      )}
      <div className="replay-menu" ref={menuRef}>
        <button
          type="button"
          className="icon-btn"
          aria-label="More video options"
          aria-expanded={menuOpen}
          aria-haspopup="menu"
          onClick={(e) => { e.stopPropagation(); setMenuOpen((o) => !o); }}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
            <circle cx="5" cy="12" r="1.75" />
            <circle cx="12" cy="12" r="1.75" />
            <circle cx="19" cy="12" r="1.75" />
          </svg>
        </button>
        {menuOpen && (
          <div ref={panelRef} className={`replay-menu-panel${isFullscreen || menuUp ? " replay-menu-panel-up" : ""}`} role="menu">
            {pipSupported && (
              <button type="button" className="replay-menu-item" role="menuitem" onClick={() => { void togglePiP(); }}>
                Picture-in-picture
              </button>
            )}
            <a
              href={downloadHref}
              className="replay-menu-item"
              role="menuitem"
              onClick={() => setMenuOpen(false)}
            >
              Download
            </a>
            <div className="replay-menu-divider" role="separator" />
            <div className="replay-menu-label">Playback speed</div>
            {PLAYBACK_SPEEDS.map((rate) => (
              <button
                key={rate}
                type="button"
                className={`replay-menu-item${playbackRate === rate ? " active" : ""}`}
                role="menuitemradio"
                aria-checked={playbackRate === rate}
                onClick={() => { onPlaybackRate(rate); setMenuOpen(false); }}
              >
                {rate === 1 ? "Normal (1×)" : `${rate}×`}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function FlagTimeline({
  markers,
  anchor,
  durationSec,
  videoDuration,
  playbackSec,
  onSeek,
  notes,
}: {
  markers: TimelineMarker[];
  anchor: number;
  durationSec?: number | null;
  videoDuration: number;
  playbackSec: number;
  onSeek: (sec: number) => void;
  /** Open notes pinned to a moment, drawn on the same track. */
  notes: NoteMoment[];
}) {
  const { focusNote, setLit } = useNoteMoments();
  const duration = Math.max(
    timelineDuration(videoDuration, durationSec, markers, anchor),
    ...notes.map((n) => n.atSec),
  );
  const pctAt = (sec: number) => (duration > 0 ? Math.min(100, Math.max(0, (sec / duration) * 100)) : 0);
  const playPct = duration > 0 ? Math.min(100, (playbackSec / duration) * 100) : 0;
  const activeMarkerId = activeMarkerIdAtTime(markers, anchor, playbackSec);
  const [hoveredMarkerId, setHoveredMarkerId] = useState<string | null>(null);

  const isListHighlighted = (id: string) => activeMarkerId === id || hoveredMarkerId === id;

  const seekFromTrack = (e: React.MouseEvent<HTMLDivElement>) => {
    if (duration <= 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    onSeek(ratio * duration);
  };

  return (
    <div className="replay-flag-timeline">
      <div className="replay-flag-timeline-head">
        <span className="replay-video-label" style={{ padding: 0 }}>{notes.length ? "Flags and notes" : "Flags"}</span>
      </div>
      {markers.length === 0 && notes.length === 0 ? (
        <div className="replay-flag-empty muted">No behavioral flags raised.</div>
      ) : (
        <>
          <div
            className="replay-flag-track"
            role="slider"
            aria-valuemin={0}
            aria-valuemax={duration}
            aria-valuenow={playbackSec}
            aria-label="Session timeline"
            tabIndex={0}
            onClick={seekFromTrack}
            onKeyDown={(e) => {
              if (duration <= 0) return;
              if (e.key === "ArrowLeft") { e.preventDefault(); onSeek(Math.max(0, playbackSec - 5)); }
              if (e.key === "ArrowRight") { e.preventDefault(); onSeek(Math.min(duration, playbackSec + 5)); }
            }}
          >
            {duration > 0 && <div className="replay-flag-playhead" style={{ left: `${playPct}%` }} />}
            {markers.map((marker) => {
              const offset = offsetSec(marker.ts, anchor);
              const pct = duration > 0 ? Math.min(100, Math.max(0, (offset / duration) * 100)) : 0;
              return (
                <button
                  key={marker.id}
                  type="button"
                  className={`replay-flag-marker${marker.vision ? " vision" : ""}`}
                  style={{ left: `${pct}%` }}
                  title={`${marker.label} · ${fmtTimecode(offset)}`}
                  aria-label={`${marker.label} at ${fmtTimecode(offset)}`}
                  onMouseEnter={() => setHoveredMarkerId(marker.id)}
                  onMouseLeave={() => setHoveredMarkerId(null)}
                  onClick={(e) => { e.stopPropagation(); onSeek(offset); }}
                />
              );
            })}
            {notes.map((n) => (
              <button
                key={n.id}
                type="button"
                className="replay-note-marker"
                style={{ left: `${pctAt(n.atSec)}%` }}
                data-tip={`${n.author} · ${fmtTimecode(n.atSec)}\n${n.body}`}
                aria-label={`Note by ${n.author} at ${fmtTimecode(n.atSec)}: ${n.body}`}
                onMouseEnter={() => setLit(n.id)}
                onMouseLeave={() => setLit(null)}
                onClick={(e) => { e.stopPropagation(); onSeek(n.atSec); focusNote(n.id); }}
              />
            ))}
          </div>
          {markers.length === 0 ? (
            <div className="replay-flag-empty muted">No behavioral flags raised.</div>
          ) : (
          <ul className="replay-flag-list">
            {markers.map((marker) => {
              const offset = offsetSec(marker.ts, anchor);
              return (
                <li key={marker.id}>
                  <button
                    type="button"
                    className={`replay-flag-item${isListHighlighted(marker.id) ? " highlighted" : ""}`}
                    onMouseEnter={() => setHoveredMarkerId(marker.id)}
                    onMouseLeave={() => setHoveredMarkerId(null)}
                    onClick={() => onSeek(offset)}
                  >
                    <span className={`badge${marker.vision ? " amber" : ""}`}>{marker.label}</span>
                    <span className="mono muted">{fmtTimecode(offset)}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          )}
        </>
      )}
    </div>
  );
}

export default function TranscriptReplayPanel({
  sessionId,
  videoUrl: initialVideoUrl,
  expiresInSec = 600,
  transcript,
  toolEvents,
  startedAt,
  durationSec,
  flags = [],
  replyByTurn,
}: {
  sessionId: string;
  videoUrl: string;
  expiresInSec?: number;
  transcript: TurnRow[];
  toolEvents: ToolEventRow[];
  startedAt: string | null;
  durationSec?: number | null;
  flags?: ReplayFlag[];
  replyByTurn?: Map<string, Reply>;
}) {
  const merged = useMemo(() => mergeTranscript(transcript, toolEvents), [transcript, toolEvents]);
  const anchor = useMemo(() => anchorMs(startedAt, merged), [startedAt, merged]);
  const profile = useAgentProfile();
  const { Conversation } = useTerms();
  const timelineMarkers = useMemo(() => buildTimelineMarkers(flags, merged, profile), [flags, merged, profile]);
  const { moments, startNote } = useNoteMoments();
  const notesAt = useMemo(() => notesByItem(moments, (sec) => activeKeyAtTime(merged, anchor, sec)), [moments, merged, anchor]);
  const publishTime = usePublishTime();
  const canWrite = useCan(PERMISSIONS.notesWrite);

  const videoRef = useRef<HTMLVideoElement>(null);
  const shellRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const transcriptRef = useRef<HTMLDivElement>(null);
  const rowRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const scrollLockUntil = useRef(0);
  const lastActiveRef = useRef<string | null>(null);
  const pendingSeek = useRef<{ time: number; play: boolean } | null>(null);

  const [videoUrl, setVideoUrl] = useState(initialVideoUrl);
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [videoDuration, setVideoDuration] = useState(0);
  const [playbackSec, setPlaybackSec] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);

  const activeBoxes = useMemo(
    () => boxesAtTime(flags, anchor, playbackSec),
    [flags, anchor, playbackSec],
  );

  const timelineLen = useMemo(
    () => timelineDuration(videoDuration, durationSec, timelineMarkers, anchor),
    [videoDuration, durationSec, timelineMarkers, anchor],
  );

  useEffect(() => {
    const video = videoRef.current;
    if (video) video.playbackRate = playbackRate;
  }, [playbackRate, videoUrl]);

  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) safePlay(video);
    else video.pause();
  }, []);

  // The signed link is set once and replaced only after it expires: swapping a
  // video's src reloads it. A playing video keeps its connection, so an expired
  // link only shows up as an error on the next range request (seek, rebuffer).
  const urlSignedAt = useRef(Date.now());
  const wasPlaying = useRef(false);
  const recoverExpiredUrl = useCallback(async () => {
    const video = videoRef.current;
    if (!video) return;
    const ageSec = (Date.now() - urlSignedAt.current) / 1000;
    if (ageSec < expiresInSec - URL_EXPIRY_MARGIN_SEC) return; // a real error, not an expired link
    pendingSeek.current = { time: video.currentTime, play: wasPlaying.current };
    const res = await fetch(`/api/sessions/${sessionId}/interview-recording`);
    if (!res.ok) return;
    const data = (await res.json()) as { url?: string };
    if (!data.url) return;
    urlSignedAt.current = Date.now();
    setVideoUrl(data.url);
  }, [sessionId, expiresInSec]);

  const onVideoLoaded = useCallback(() => {
    const video = videoRef.current;
    const pending = pendingSeek.current;
    if (!video || !pending) return;
    pendingSeek.current = null;
    seekVideo(video, pending.time, pending.play);
  }, []);

  useEffect(() => {
    if (!activeKey || activeKey === lastActiveRef.current) return;
    if (Date.now() < scrollLockUntil.current) return;
    lastActiveRef.current = activeKey;
    const container = scrollRef.current;
    const row = rowRefs.current.get(activeKey);
    if (container && row) scrollRowToTop(container, row);
  }, [activeKey]);

  const onTimeUpdate = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    setPlaybackSec(video.currentTime);
    publishTime(video.currentTime);
    setActiveKey(activeKeyAtTime(merged, anchor, video.currentTime));
  }, [merged, anchor, publishTime]);

  const onVideoMetadata = useCallback(() => {
    const video = videoRef.current;
    if (!video || !Number.isFinite(video.duration)) return;
    setVideoDuration(video.duration);
  }, []);

  /** Jump to `sec`; `play` starts playback there, otherwise it keeps playing or paused. */
  const seekTo = useCallback((sec: number, play?: boolean) => {
    const video = videoRef.current;
    if (!video) return;
    seekVideo(video, sec, play ?? !video.paused);
    setPlaybackSec(sec);
    publishTime(sec);
    setActiveKey(activeKeyAtTime(merged, anchor, sec));
  }, [merged, anchor, publishTime]);

  usePlayerHandle({
    seek: seekTo,
    time: () => videoRef.current?.currentTime ?? null,
    pause: () => videoRef.current?.pause(),
  });
  // Nothing plays once the replay is gone.
  useEffect(() => () => publishTime(null), [publishTime]);

  /** Start a note in the notes panel at the playhead (pauses: you're writing about this moment). */
  const noteHere = useCallback(() => {
    const video = videoRef.current;
    if (!video || !canWrite) return;
    video.pause();
    startNote({ atSec: Math.floor(video.currentTime), quote: null });
  }, [canWrite, startNote]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== NOTE_SHORTCUT || e.metaKey || e.ctrlKey || e.altKey || isTyping(e.target)) return;
      e.preventDefault();
      noteHere();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [noteHere]);

  /** Transcript text being selected: finishing the selection must not seek. */
  const selecting = () => !!window.getSelection()?.toString();

  if (merged.length === 0) return <div className="empty">No transcript.</div>;

  return (
    <div className="replay-split">
      <div className="replay-video-col">
        <div className="replay-video-label">{Conversation} recording</div>
        <div className="replay-video-shell" ref={shellRef}>
          <div className="replay-video-stage">
            <video
              ref={videoRef}
              src={videoUrl}
              preload="auto"
              playsInline
              // @ts-expect-error fetchPriority is valid on video in modern browsers
              fetchPriority="high"
              className="replay-video"
              onTimeUpdate={onTimeUpdate}
              onLoadedMetadata={onVideoMetadata}
              onDurationChange={onVideoMetadata}
              onLoadedData={onVideoLoaded}
              onPlay={() => { wasPlaying.current = true; setIsPlaying(true); }}
              onPause={() => { wasPlaying.current = false; setIsPlaying(false); }}
              onError={() => { void recoverExpiredUrl(); }}
            />
            <VisionBboxOverlay videoRef={videoRef} boxes={activeBoxes} />
          </div>
          <ReplayControls
            videoRef={videoRef}
            shellRef={shellRef}
            downloadHref={`/api/sessions/${sessionId}/interview-recording?download=1`}
            isPlaying={isPlaying}
            onTogglePlay={togglePlay}
            playbackSec={playbackSec}
            duration={timelineLen}
            playbackRate={playbackRate}
            onPlaybackRate={setPlaybackRate}
            onAddNote={canWrite ? noteHere : undefined}
          />
        </div>
        <FlagTimeline
          markers={timelineMarkers}
          anchor={anchor}
          durationSec={durationSec}
          videoDuration={videoDuration}
          playbackSec={playbackSec}
          onSeek={seekTo}
          notes={moments}
        />
      </div>
      <div
        className="replay-transcript-col"
        ref={scrollRef}
        onScroll={() => { scrollLockUntil.current = Date.now() + 2000; }}
      >
        <div className="transcript replay-transcript" ref={transcriptRef}>
          <TranscriptSelection container={transcriptRef} />
          {merged.map((item, i) => {
            if (item._kind === "turn") {
              const key = itemKey(item);
              const isActive = activeKey === key;
              const at = itemStartSec(merged, i, anchor);
              return (
                <TranscriptTurn
                  key={key}
                  turn={item}
                  startMs={anchor}
                  atSec={at}
                  reply={replyByTurn?.get(item.id)}
                  noteIds={notesAt.get(key)}
                  ref={(el) => { if (el) rowRefs.current.set(key, el); else rowRefs.current.delete(key); }}
                  className={`turn-seekable${isActive ? " active" : ""}`}
                  onClick={() => { if (!selecting()) seekTo(at, true); }}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); seekTo(at, true); } }}
                />
              );
            }
            return (
              <div
                key={itemKey(item)}
                ref={(el) => {
                  const k = itemKey(item);
                  if (el) rowRefs.current.set(k, el);
                  else rowRefs.current.delete(k);
                }}
              >
                <ToolCallRow item={item} active={activeKey === itemKey(item)} startMs={anchor} />
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
