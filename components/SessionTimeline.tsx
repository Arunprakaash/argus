"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { LocalTime } from "@/components/timezone";
import { STAGES, latencyLevel, fmtSec, fmtClock, toolLabel, type Activity, type Marker } from "@/lib/response-time";
import { useChartTip } from "./ChartTip";

type LogEvent = { id: string | number; source: string; type: string; ts: string; summary?: string };

const LABEL_W = 116;
const ZOOMS = [1, 2, 4, 8] as const;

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
  for (const s of [5, 10, 15, 30, 60, 120, 300, 600]) if (s >= target) return s;
  return 900;
}

export default function SessionTimeline({ activity, events }: { activity: Activity; events: LogEvent[] }) {
  const tip = useChartTip();
  const trackRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(800);
  const [zoom, setZoom] = useState<(typeof ZOOMS)[number]>(1);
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

  const { start, end, segments, markers, replies } = activity;
  const duration = Math.max(1, end - start);
  const pxPerSec = (width / duration) * zoom;
  const total = duration * pxPerSec;
  const x = (t: number) => (t - start) * pxPerSec;
  const step = niceStep(pxPerSec);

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
    return [...markers].sort((a, b) => a.at - b.at).map((m) => {
      const px = Math.max(8, (m.at - start) * pxPerSec);
      let row = rows.findIndex((last) => px - last > 16);
      if (row === -1) { row = rows.length; rows.push(px); } else rows[row] = px;
      return { m, px, row: Math.min(row, 2) };
    });
  }, [markers, start, pxPerSec]);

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
          <div className="tl-zoom" role="group" aria-label="Zoom">
            {ZOOMS.map((z) => (
              <button key={z} type="button" className={zoom === z ? "on" : ""} onClick={() => setZoom(z)}>{z === 1 ? "Fit" : `${z}×`}</button>
            ))}
          </div>
        </div>
        <div className="card-b">
          <div className="tl-legend">
            <span><i className="tl-key cand" />Candidate speaking</span>
            <span><i className="tl-key agent" />Agent speaking</span>
            <span><i className="tl-key think" />Agent thinking</span>
            <span><i className="tl-key wait" />Reply wait</span>
            <span><i className="tl-key wait slow" />Slow ({"≥"}3 s)</span>
            <span><i className="tl-key wait very" />Very slow ({"≥"}5 s)</span>
          </div>
          <div className="tl-frame">
            <div className="tl-labels" style={{ width: LABEL_W }}>
              <div className="tl-axis-l" />
              <div className="tl-lane-l">Candidate</div>
              <div className="tl-lane-l">Agent</div>
              <div className="tl-lane-l">Reply wait</div>
              <div className="tl-lane-l tl-ev-l">Events</div>
            </div>
            <div className="tl-scroll" ref={trackRef}>
              <div className="tl-track" style={{ width: total }}>
                <div className="tl-axis">
                  {Array.from({ length: Math.floor(duration / step) + 1 }, (_, i) => i * step).map((t) => (
                    <span key={t} style={{ left: t * pxPerSec }}>{fmtClock(t)}</span>
                  ))}
                </div>
                <div className="tl-gridlines">
                  {Array.from({ length: Math.floor(duration / step) + 1 }, (_, i) => i * step).map((t) => (
                    <i key={t} style={{ left: t * pxPerSec }} />
                  ))}
                </div>

                {/* Candidate */}
                <div className="tl-lane">
                  {segments.filter((s) => s.lane === "candidate").map((s, i) => (
                    <div
                      key={`c${i}`}
                      className={`tl-seg ${s.kind === "away" ? "away" : "cand"}`}
                      style={{ left: x(s.from), width: Math.max(2, (s.to - s.from) * pxPerSec) }}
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
                  {segments.filter((s) => s.lane === "agent").sort((a, b) => (a.kind === "thinking" ? -1 : 1) - (b.kind === "thinking" ? -1 : 1)).map((s, i) => (
                    <div
                      key={`a${i}`}
                      className={`tl-seg ${s.kind === "thinking" ? "think" : "agent"}`}
                      style={{ left: x(s.from), width: Math.max(2, (s.to - s.from) * pxPerSec) }}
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
                  {replies.map((r) => {
                    const lvl = latencyLevel(r.e2e);
                    const w = Math.max(2, (r.at - r.waitFrom) * pxPerSec);
                    return (
                      <div
                        key={`w${r.n}`}
                        className={`tl-seg wait ${lvl === "very_slow" ? "very" : lvl}`}
                        style={{ left: x(r.waitFrom), width: w }}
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
