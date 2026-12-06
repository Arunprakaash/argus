"use client";

import { useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from "react";
import { LocalTime } from "@/components/timezone";
import { STAGES, latencyLevel, fmtSec, fmtClock, toolLabel, type Activity, type Marker } from "@/lib/response-time";
import { useChartTip } from "./ChartTip";

type LogEvent = { id: string | number; source: string; type: string; ts: string; summary?: string };

const LABEL_W = 116;
const MIN_SPAN = 4; // seconds — the closest you can zoom in
const DRAG_PX = 5;  // movement before a press becomes a zoom-drag

type View = { from: number; to: number } | null;

/** Clamp a time window to the session; a window covering everything means "not zoomed". */
function fitView(from: number, to: number, start: number, end: number): View {
  const duration = end - start;
  const span = Math.min(duration, Math.max(MIN_SPAN, to - from));
  if (span >= duration - 0.01) return null;
  const f = Math.max(start, Math.min(from, end - span));
  return { from: f, to: f + span };
}

const MARKER_GLYPH: Record<string, string> = {
  tool: "◆", interruption: "↯", flag: "⚑", vision: "◉", room: "○", close: "■",
};
const MARKER_NAME: Record<string, string> = {
  tool: "Tool call", interruption: "False interruption", flag: "Flag", vision: "Proctoring", room: "Room", close: "Closed",
};

const LOG_GROUPS: { key: string; label: string; match: (t: string) => boolean; defaultOn: boolean }[] = [
  { key: "conv", label: "Conversation", match: (t) => t === "conversation_item_added", defaultOn: true },
  { key: "tools", label: "Tool calls", match: (t) => t === "function_tools_executed", defaultOn: true },
  { key: "room", label: "Room & session", match: (t) => /^(participant_|track_|data_received|close|agent_false_interruption)/.test(t), defaultOn: true },
  { key: "vision", label: "Proctoring", match: (t) => t.startsWith("vision_"), defaultOn: true },
  { key: "state", label: "State changes", match: (t) => t.endsWith("_state_changed"), defaultOn: false },
];
const groupOf = (t: string) => LOG_GROUPS.find((g) => g.match(t))?.key ?? "other";

function niceStep(pxPerSec: number): number {
  // aim for a tick every ~90px
  const target = 90 / pxPerSec;
  for (const s of [1, 2, 5, 10, 15, 30, 60, 120, 300, 600]) if (s >= target) return s;
  return 900;
}

export default function SessionTimeline({ activity, events }: { activity: Activity; events: LogEvent[] }) {
  const tip = useChartTip();
  const trackRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(800);
  const [view, setView] = useState<View>(null);
  const [sel, setSel] = useState<{ a: number; b: number } | null>(null);
  const drag = useRef<{ x0: number; id: number; active: boolean } | null>(null);
  const [groups, setGroups] = useState<Record<string, boolean>>(
    Object.fromEntries([...LOG_GROUPS.map((g) => [g.key, g.defaultOn]), ["other", true]]),
  );

  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(320, e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const { start, segments, markers, replies } = activity;
  const end = Math.max(activity.end, start + 1);
  const duration = end - start;
  const vFrom = view?.from ?? start, vTo = view?.to ?? end;
  const pxPerSec = width / (vTo - vFrom);
  const x = (t: number) => (t - vFrom) * pxPerSec;
  const step = niceStep(pxPerSec);
  const inView = (from: number, to: number) => to > vFrom && from < vTo;
  // Clip a span to the visible window.
  const box = (from: number, to: number) => {
    const l = Math.max(0, x(from)), r = Math.min(width, x(to));
    return { left: l, width: Math.max(2, r - l) };
  };
  const ticks: number[] = [];
  for (let t = Math.ceil((vFrom - start) / step) * step; t <= vTo - start + 1e-6; t += step) ticks.push(t);

  // Ctrl/⌘ + wheel or trackpad pinch zooms around the pointer; sideways scroll pans while zoomed.
  const live = useRef({ start, end, width, view });
  live.current = { start, end, width, view };
  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      const { start, end, width, view } = live.current;
      const vf = view?.from ?? start, vt = view?.to ?? end, span = vt - vf;
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const at = vf + ((e.clientX - el.getBoundingClientRect().left) / width) * span;
        const k = Math.exp(Math.max(-1, Math.min(1, e.deltaY * 0.01)));
        setView(fitView(at - (at - vf) * k, at + (vt - at) * k, start, end));
      } else if (view && Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
        e.preventDefault();
        const d = (e.deltaX / width) * span;
        setView(fitView(vf + d, vt + d, start, end));
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  // Drag across the map to zoom into that stretch.
  const localX = (clientX: number) => {
    const r = trackRef.current?.getBoundingClientRect();
    return Math.max(0, Math.min(width, clientX - (r?.left ?? 0)));
  };
  const dragHandlers = {
    onPointerDown: (ev: RPointerEvent<HTMLDivElement>) => {
      if (ev.button !== 0) return;
      drag.current = { x0: localX(ev.clientX), id: ev.pointerId, active: false };
    },
    onPointerMove: (ev: RPointerEvent<HTMLDivElement>) => {
      const d = drag.current;
      if (!d) return;
      const x1 = localX(ev.clientX);
      if (!d.active) {
        if (Math.abs(x1 - d.x0) < DRAG_PX) return;
        d.active = true;
        try { ev.currentTarget.setPointerCapture(d.id); } catch { /* pointer already gone */ }
        tip.hide();
      }
      setSel({ a: d.x0, b: x1 });
    },
    onPointerUp: (ev: RPointerEvent<HTMLDivElement>) => {
      const d = drag.current;
      drag.current = null;
      setSel(null);
      if (!d?.active) return;
      const a = Math.min(d.x0, localX(ev.clientX)), b = Math.max(d.x0, localX(ev.clientX));
      if (b - a < DRAG_PX * 2) return;
      setView(fitView(vFrom + a / pxPerSec, vFrom + b / pxPerSec, start, end));
    },
    onPointerCancel: () => { drag.current = null; setSel(null); },
    onDoubleClick: () => setView(null),
  };

  const summary = useMemo(() => {
    const sum = (lane: string, kind: string) => segments.filter((s) => s.lane === lane && s.kind === kind).reduce((a, s) => a + (s.to - s.from), 0);
    const cand = sum("candidate", "speaking");
    const agent = sum("agent", "speaking");
    const silence = Math.max(0, duration - cand - agent);
    return {
      cand, agent, silence,
      tools: markers.filter((m) => m.kind === "tool").length,
      interruptions: markers.filter((m) => m.kind === "interruption").length,
      slow: replies.filter((r) => latencyLevel(r.e2e) !== "ok").length,
    };
  }, [segments, markers, replies, duration]);

  const pct = (v: number) => `${Math.round((v / duration) * 100)}%`;
  const span = (from: number, to: number) => `${fmtClock(from - start)}–${fmtClock(to - start)} · ${fmtSec(to - from)}`;

  // Collision-avoid marker rows so nearby events don't overlap.
  const placedMarkers = useMemo(() => {
    const rows: number[] = [];
    return markers.filter((m) => m.at >= vFrom && m.at <= vTo).sort((a, b) => a.at - b.at).map((m) => {
      const px = Math.min(width - 8, Math.max(8, (m.at - vFrom) * pxPerSec));
      let row = rows.findIndex((last) => px - last > 16);
      if (row === -1) { row = rows.length; rows.push(px); } else rows[row] = px;
      return { m, px, row: Math.min(row, 2) };
    });
  }, [markers, vFrom, vTo, pxPerSec, width]);

  const visibleEvents = events.filter((e) => groups[groupOf(e.type)] ?? true);

  return (
    <div className="tl">
      <div className="verdict-strip">
        <div className="vtile"><div className="vt-l">Candidate talking</div><div className="vt-v">{fmtClock(summary.cand)} <span className="vt-s">{pct(summary.cand)}</span></div></div>
        <div className="vtile"><div className="vt-l">Agent talking</div><div className="vt-v">{fmtClock(summary.agent)} <span className="vt-s">{pct(summary.agent)}</span></div></div>
        <div className="vtile"><div className="vt-l">Silence</div><div className="vt-v">{fmtClock(summary.silence)} <span className="vt-s">{pct(summary.silence)}</span></div></div>
        <div className="vtile"><div className="vt-l">Slow replies</div><div className="vt-v">{summary.slow}</div></div>
        <div className="vtile"><div className="vt-l">Tool calls</div><div className="vt-v">{summary.tools}</div></div>
        <div className="vtile"><div className="vt-l">Interruptions</div><div className="vt-v">{summary.interruptions}</div></div>
      </div>

      <div className="card">
        <div className="card-h">
          <span>Conversation map</span>
          {view ? (
            <span className="tl-zoomed">
              <span className="tl-range">{fmtClock(vFrom - start)}–{fmtClock(vTo - start)}</span>
              <button type="button" className="tl-reset" onClick={() => setView(null)}>Reset</button>
            </span>
          ) : (
            <span className="tl-hint">Drag to zoom</span>
          )}
        </div>
        <div className="card-b">
          <div className="tl-legend">
            <span><i className="tl-key cand" />Candidate</span>
            <span><i className="tl-key agent" />Agent</span>
            <span><i className="tl-key think" />Thinking</span>
            <span><i className="tl-key wait" />Reply wait</span>
            <span><i className="tl-key wait slow" />3s+</span>
            <span><i className="tl-key wait very" />5s+</span>
          </div>
          <div className="tl-frame">
            <div className="tl-labels" style={{ width: LABEL_W }}>
              <div className="tl-axis-l" />
              <div className="tl-lane-l">Candidate</div>
              <div className="tl-lane-l">Agent</div>
              <div className="tl-lane-l">Reply wait</div>
              <div className="tl-lane-l tl-ev-l">Events</div>
            </div>
            <div className={`tl-scroll${sel ? " dragging" : ""}`} ref={trackRef} {...dragHandlers}>
              <div className="tl-track">
                <div className="tl-axis">
                  {ticks.map((t) => (
                    <span key={t} className={x(start + t) > width - 40 ? "end" : undefined} style={{ left: x(start + t) }}>{fmtClock(t)}</span>
                  ))}
                </div>
                <div className="tl-gridlines">
                  {ticks.map((t) => <i key={t} style={{ left: x(start + t) }} />)}
                </div>
                {sel && (
                  <div className="tl-sel" style={{ left: Math.min(sel.a, sel.b), width: Math.abs(sel.b - sel.a) }}>
                    <span>{fmtClock(vFrom - start + Math.min(sel.a, sel.b) / pxPerSec)}–{fmtClock(vFrom - start + Math.max(sel.a, sel.b) / pxPerSec)}</span>
                  </div>
                )}

                {/* Candidate */}
                <div className="tl-lane">
                  {segments.filter((s) => s.lane === "candidate" && inView(s.from, s.to)).map((s, i) => (
                    <div
                      key={`c${i}`}
                      className={`tl-seg ${s.kind === "away" ? "away" : "cand"}`}
                      style={box(s.from, s.to)}
                      onPointerMove={(ev) => tip.show(ev, {
                        title: s.kind === "away" ? `Candidate away · ${span(s.from, s.to)}` : `Candidate · ${span(s.from, s.to)}`,
                        note: s.text ? `“${s.text}”` : undefined,
                      })}
                      onPointerLeave={tip.hide}
                    />
                  ))}
                </div>

                {/* Agent */}
                <div className="tl-lane">
                  {segments.filter((s) => s.lane === "agent" && inView(s.from, s.to)).sort((a, b) => (a.kind === "thinking" ? -1 : 1) - (b.kind === "thinking" ? -1 : 1)).map((s, i) => (
                    <div
                      key={`a${i}`}
                      className={`tl-seg ${s.kind === "thinking" ? "think" : "agent"}`}
                      style={box(s.from, s.to)}
                      onPointerMove={(ev) => tip.show(ev, {
                        title: s.kind === "thinking" ? `Agent thinking · ${span(s.from, s.to)}` : `Agent · ${span(s.from, s.to)}`,
                        note: s.text ? `“${s.text}”` : undefined,
                      })}
                      onPointerLeave={tip.hide}
                    />
                  ))}
                </div>

                {/* Response waits */}
                <div className="tl-lane">
                  {replies.filter((r) => inView(r.waitFrom, r.at)).map((r) => {
                    const lvl = latencyLevel(r.e2e);
                    const b = box(r.waitFrom, r.at);
                    const w = b.width;
                    return (
                      <div
                        key={`w${r.n}`}
                        className={`tl-seg wait ${lvl === "very_slow" ? "very" : lvl}`}
                        style={b}
                        onPointerMove={(ev) => tip.show(ev, {
                          title: `Reply #${r.n} · ${fmtSec(r.e2e, 2)}${lvl === "ok" ? "" : lvl === "slow" ? " · Slow" : " · Very slow"}`,
                          rows: STAGES.map((s) => ({ label: s.short, value: fmtSec(r[s.key], 2), color: s.color })),
                          note: r.tools.length ? `Tool: ${r.tools.map(toolLabel).join(", ")}` : undefined,
                        })}
                        onPointerLeave={tip.hide}
                      >
                        {w > 34 && lvl !== "ok" && <span>{fmtSec(r.e2e)}</span>}
                      </div>
                    );
                  })}
                </div>

                {/* Events */}
                <div className="tl-lane tl-ev">
                  {placedMarkers.map(({ m, px, row }, i) => (
                    <MarkerPin key={i} m={m} px={px} row={row} rel={m.at - start} onTip={tip.show} onHide={tip.hide} />
                  ))}
                </div>
              </div>
            </div>
          </div>
          <div className="tl-legend tl-legend-ev">
            {Object.entries(MARKER_GLYPH).filter(([k]) => markers.some((m) => m.kind === k)).map(([k, g]) => (
              <span key={k}><b className={`tl-glyph ${k}`}>{g}</b>{MARKER_NAME[k]}</span>
            ))}
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-h">
          <span>Event log <span className="muted" style={{ fontWeight: 400, fontSize: 12 }}>{visibleEvents.length} of {events.length}</span></span>
          <div className="tl-filters">
            {LOG_GROUPS.map((g) => (
              <button key={g.key} type="button" className={`chip-btn${groups[g.key] ? " on" : ""}`} onClick={() => setGroups((s) => ({ ...s, [g.key]: !s[g.key] }))}>
                {g.label}
              </button>
            ))}
          </div>
        </div>
        <div className="tl-log">
          <table>
            <thead><tr><th style={{ width: 70 }}>At</th><th style={{ width: 110 }}>Time</th><th style={{ width: 200 }}>Event</th><th>Details</th></tr></thead>
            <tbody>
              {visibleEvents.map((e) => (
                <tr key={e.id}>
                  <td className="mono">{fmtClock(new Date(e.ts).getTime() / 1000 - start)}</td>
                  <td className="mono"><LocalTime iso={e.ts} /></td>
                  <td className="mono">{e.type}</td>
                  <td className="tl-sum">{e.summary || <span className="muted">—</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      {tip.node}
    </div>
  );
}

function MarkerPin({ m, px, row, rel, onTip, onHide }: { m: Marker; px: number; row: number; rel: number; onTip: ReturnType<typeof useChartTip>["show"]; onHide: () => void }) {
  return (
    <button
      type="button"
      className={`tl-pin ${m.kind}`}
      style={{ left: px, top: 4 + row * 15 }}
      aria-label={`${m.label} at ${fmtClock(rel)}`}
      onPointerMove={(ev) => onTip(ev, { title: `${MARKER_NAME[m.kind] ?? m.kind} · ${fmtClock(rel)}`, rows: [{ label: m.label, value: "" }], note: m.detail })}
      onPointerLeave={onHide}
      onFocus={(ev) => { const r = ev.currentTarget.getBoundingClientRect(); onTip({ clientX: r.right, clientY: r.bottom }, { title: `${MARKER_NAME[m.kind] ?? m.kind} · ${fmtClock(rel)}`, rows: [{ label: m.label, value: "" }], note: m.detail }); }}
      onBlur={onHide}
    >
      {MARKER_GLYPH[m.kind] ?? "•"}
    </button>
  );
}
