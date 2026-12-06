"use client";

import { Fragment, useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from "react";
import { LocalTime } from "@/components/timezone";
import { STAGES, latencyLevel, fmtSec, fmtClock, toolLabel, type Activity, type Marker } from "@/lib/response-time";
import { useChartTip } from "./ChartTip";

type LogEvent = { id: string | number; source: string; type: string; ts: string; summary?: string };

const LABEL_W = 124;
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

/* One icon per kind of event (Lucide paths), so the events lane reads at a glance. */
const ICON_PATHS: Record<string, string[]> = {
  tool: ["M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"],
  interruption: ["M13 2 3 14h9l-1 8 10-12h-9l1-8z"],
  flag: ["M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z", "M4 22v-7"],
  vision: ["M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z", "M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z"],
  room: ["M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2", "M12 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8z"],
  close: ["M12 2v10", "M18.4 6.6a9 9 0 1 1-12.77.04"],
  alert: ["M12 9v4", "M12 17h.01", "M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"],
  timer: ["M10 2h4", "M12 14l3-3", "M12 6a8 8 0 1 0 0 16 8 8 0 0 0 0-16z"],
  pulse: ["M22 12h-4l-3 9L9 3l-3 9H2"],
};
function Icon({ name, size = 12, stroke = 2.2 }: { name: string; size?: number; stroke?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {(ICON_PATHS[name] ?? ICON_PATHS.tool).map((d) => <path key={d} d={d} />)}
    </svg>
  );
}
const MARKER_KINDS = ["tool", "interruption", "flag", "vision", "room", "close"] as const;
const MARKER_NAME: Record<string, string> = {
  tool: "Tool call", interruption: "Interruption", flag: "Flag", vision: "Proctoring", room: "Room", close: "Session closed",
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
  const [guide, setGuide] = useState<number | null>(null);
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

  // Badges sit on one row per lane; any badge too close to the previous one
  // joins it as a group (shown with a count), so lanes keep a fixed height.
  const place = (list: Marker[]) => {
    const GAP = 25;
    const groups: { ms: Marker[]; px: number }[] = [];
    for (const m of list.filter((m) => m.at >= vFrom && m.at <= vTo).sort((a, b) => a.at - b.at)) {
      const px = Math.min(width - 12, Math.max(12, (m.at - vFrom) * pxPerSec));
      const prev = groups[groups.length - 1];
      if (prev && px - prev.px < GAP) prev.ms.push(m);
      else groups.push({ ms: [m], px });
    }
    return groups;
  };
  const toolPins = useMemo(() => place(markers.filter((m) => m.kind === "tool")), [markers, vFrom, vTo, pxPerSec, width]); // eslint-disable-line react-hooks/exhaustive-deps
  const eventPins = useMemo(() => place(markers.filter((m) => m.kind !== "tool")), [markers, vFrom, vTo, pxPerSec, width]); // eslint-disable-line react-hooks/exhaustive-deps

  // Slow replies print their time next to the bar only where it won't collide.
  const waitLabels = useMemo(() => {
    const show = new Set<number>();
    const vis = replies.filter((r) => r.at > vFrom && r.waitFrom < vTo).sort((a, b) => a.waitFrom - b.waitFrom);
    let busyTo = -Infinity;
    vis.forEach((r, i) => {
      const l = Math.max(0, (r.waitFrom - vFrom) * pxPerSec), rgt = Math.min(width, (r.at - vFrom) * pxPerSec);
      if (latencyLevel(r.e2e) === "ok") { busyTo = Math.max(busyTo, rgt); return; }
      if (rgt - l > 44) { busyTo = Math.max(busyTo, rgt); return; } // fits inside the bar
      const from = rgt + 4, to = from + (latencyLevel(r.e2e) === "very_slow" ? 46 : 34);
      const next = vis[i + 1] ? (vis[i + 1].waitFrom - vFrom) * pxPerSec : Infinity;
      if (from > busyTo + 2 && to < next - 2 && to < width) { show.add(r.n); busyTo = to; } else busyTo = Math.max(busyTo, rgt);
    });
    return show;
  }, [replies, vFrom, vTo, pxPerSec, width]);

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
            <i className="tl-sep" />
            <span><i className="tl-key wait" />Reply wait</span>
            <span><i className="tl-key wait slow" />3s+</span>
            <span><i className="tl-key wait very" />5s+</span>
          </div>
          <div className="tl-frame">
            <div className="tl-labels" style={{ width: LABEL_W }}>
              <div className="tl-axis-l" />
              <div className="tl-lane-l"><i className="tl-dot" style={{ background: "var(--tl-cand)" }} />Candidate</div>
              <div className="tl-lane-l"><i className="tl-dot" style={{ background: "var(--tl-agent)" }} />Agent</div>
              <div className="tl-lane-l"><Icon name="timer" size={14} stroke={2} />Reply wait</div>
              <div className="tl-lane-l"><Icon name="tool" size={14} stroke={2} />Tool calls</div>
              <div className="tl-lane-l tl-last"><Icon name="pulse" size={14} stroke={2} />Events</div>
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
                {guide != null && !sel && <div className="tl-guide" style={{ left: guide }} />}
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
                    const cls = lvl === "very_slow" ? "very" : lvl;
                    const b = box(r.waitFrom, r.at);
                    const label = lvl === "ok" ? null : <>{lvl === "very_slow" && <Icon name="alert" size={10} stroke={2.6} />}{fmtSec(r.e2e)}</>;
                    const inside = b.width > 44;
                    return (
                      <Fragment key={`w${r.n}`}>
                        <div
                          className={`tl-seg wait ${cls}`}
                          style={b}
                          onPointerMove={(ev) => tip.show(ev, {
                            title: `Reply #${r.n} · ${fmtSec(r.e2e, 2)}${lvl === "ok" ? "" : lvl === "slow" ? " · Slow" : " · Very slow"}`,
                            rows: STAGES.map((s) => ({ label: s.short, value: fmtSec(r[s.key], 2), color: s.color })),
                            note: r.tools.length ? `Tool: ${r.tools.map(toolLabel).join(", ")}` : undefined,
                          })}
                          onPointerLeave={tip.hide}
                        >
                          {label && inside && <span>{label}</span>}
                        </div>
                        {label && !inside && waitLabels.has(r.n) && (
                          <span className={`tl-wl ${cls}`} style={{ left: b.left + b.width + 4 }}>{label}</span>
                        )}
                      </Fragment>
                    );
                  })}
                </div>

                {/* Tool calls */}
                <div className="tl-lane">
                  {toolPins.map(({ ms, px }) => (
                    <MarkerPin key={`${ms[0].at}-${ms[0].kind}`} ms={ms} px={px} start={start}
                      onTip={(ev, c) => { setGuide(px); tip.show(ev, c); }}
                      onHide={() => { setGuide(null); tip.hide(); }} />
                  ))}
                </div>

                {/* Other events */}
                <div className="tl-lane tl-last">
                  {eventPins.map(({ ms, px }) => (
                    <MarkerPin key={`${ms[0].at}-${ms[0].kind}`} ms={ms} px={px} start={start}
                      onTip={(ev, c) => { setGuide(px); tip.show(ev, c); }}
                      onHide={() => { setGuide(null); tip.hide(); }} />
                  ))}
                </div>
              </div>
            </div>
          </div>
          <div className="tl-legend tl-legend-ev">
            {MARKER_KINDS.filter((k) => markers.some((m) => m.kind === k)).map((k) => (
              <span key={k}><i className={`tl-badge k-${k}`}><Icon name={k} size={10} /></i>{MARKER_NAME[k]}</span>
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

const SEVERITY = ["flag", "interruption", "vision", "tool", "close", "room"];

function MarkerPin({ ms, px, start, onTip, onHide }: { ms: Marker[]; px: number; start: number; onTip: ReturnType<typeof useChartTip>["show"]; onHide: () => void }) {
  // A group shows its most important kind; the tooltip lists everything in it.
  const lead = [...ms].sort((a, b) => SEVERITY.indexOf(a.kind) - SEVERITY.indexOf(b.kind))[0];
  const at = fmtClock(ms[0].at - start);
  const content = ms.length === 1
    ? { title: `${MARKER_NAME[lead.kind] ?? lead.kind} · ${at}`, rows: [{ label: lead.label, value: "" }], note: lead.detail }
    : {
        title: `${ms.length} ${ms.every((m) => m.kind === "tool") ? "tool calls" : "events"} · ${at}–${fmtClock(ms[ms.length - 1].at - start)}`,
        rows: ms.slice(0, 8).map((m) => ({ label: `${MARKER_NAME[m.kind] ?? m.kind}: ${m.label}`, value: fmtClock(m.at - start) })),
        note: ms.length > 8 ? `+${ms.length - 8} more · drag to zoom in` : "Drag across to zoom in",
      };
  return (
    <button
      type="button"
      className={`tl-pin k-${lead.kind}`}
      style={{ left: px, top: 8 }}
      aria-label={ms.length === 1 ? `${lead.label} at ${at}` : `${content.title}`}
      onPointerMove={(ev) => onTip(ev, content)}
      onPointerLeave={onHide}
      onFocus={(ev) => { const r = ev.currentTarget.getBoundingClientRect(); onTip({ clientX: r.right, clientY: r.bottom }, content); }}
      onBlur={onHide}
    >
      <Icon name={lead.kind} />
      {ms.length > 1 && <b className="tl-pin-n">{ms.length}</b>}
    </button>
  );
}
