// The session player: an MCP App view shown in the conversation for get_session.
// It runs in the host's sandboxed iframe and reaches Argus only through the host
// (callServerTool), so it carries no credentials of its own.
//
// get_session's result gives the scorecard (outcome, questions, reply times,
// flags, notes); the view then pages the transcript with get_transcript and asks
// get_session_media for short-lived recording links. Times are seconds from the
// session's start, which is also where the recording starts (as in the
// dashboard replay).

import { App, applyDocumentTheme, applyHostFonts, applyHostStyleVariables, type McpUiHostContext } from "@modelcontextprotocol/ext-apps";
import type { CallToolResult } from "@modelcontextprotocol/server";
import { fmtClock, fmtSec, SLOW_SEC } from "../../../response-time";
import { titleCase } from "../../../format";
import { withMoment } from "../../../moments";
import { binSpeakers, markersOf, resultData, spansOf, turnAt, turnStart, type Marker, type Media, type Summary, type Turn } from "./model";

/** Pages of get_transcript to read at most (200 turns each). */
const MAX_TRANSCRIPT_PAGES = 10;
const TRANSCRIPT_PAGE = 200;
/** Quiet time after a pause or seek before telling the model where the user is. */
const CONTEXT_DEBOUNCE_MS = 800;
/** Slices in the overview strip. */
const STRIP_BINS = 110;
/** How long a flag or note stays on the video after its moment. */
const MOMENT_SHOW_SEC = 5;
/** Jumping to a flag or note starts this much earlier, to hear the lead-up. */
const MOMENT_LEAD_SEC = 2;
const SPEEDS = [1, 1.5, 2];

const app = new App({ name: "Argus session player", version: "0.2.0" });
const root = document.getElementById("root")!;

// ── DOM helpers ─────────────────────────────────────────────────────────────

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> & { class?: string } = {}, ...kids: (Node | string | null)[]) {
  const { class: cls, ...rest } = props;
  const node = Object.assign(document.createElement(tag), rest);
  if (cls) node.className = cls;
  for (const k of kids) if (k != null) node.append(k);
  return node;
}

/** An inline line icon (24px grid, currentColor), drawn like the dashboard's components/icons.tsx. */
function icon(paths: string) {
  const tpl = document.createElement("template");
  tpl.innerHTML = `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
  return tpl.content.firstElementChild as SVGSVGElement;
}
const ICONS = {
  flag: '<path d="M5 21V4M5 4h11l-2 4 2 4H5" fill="currentColor" fill-opacity=".25"/>',
  note: '<path d="M12 3a9 9 0 1 1 0 18H3v-9a9 9 0 0 1 9-9Z" fill="currentColor" fill-opacity=".25"/>',
  play: '<path d="M7 4.5v15l12-7.5z" fill="currentColor"/>',
  pause: '<rect x="6" y="4.5" width="4" height="15" rx="1" fill="currentColor"/><rect x="14" y="4.5" width="4" height="15" rx="1" fill="currentColor"/>',
  external: '<path d="M9 5h10v10M19 5 6 18"/>',
  expand: '<path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"/>',
  collapse: '<path d="M4 14h6v6M20 10h-6V4M10 14l-7 7M14 10l7-7"/>',
};

const showMessage = (text: string) => root.replaceChildren(el("p", { class: "message" }, text));

// ── Host bridge ─────────────────────────────────────────────────────────────

function applyContext(ctx: McpUiHostContext | undefined) {
  if (!ctx) return;
  if (ctx.theme) applyDocumentTheme(ctx.theme);
  if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
  if (ctx.styles?.css?.fonts) applyHostFonts(ctx.styles.css.fonts);
  if (ctx.displayMode) document.body.dataset.displayMode = ctx.displayMode;
}

/** A tool's structured result, or an Error with its text when the call failed. */
async function call<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const res: CallToolResult = await app.callServerTool({ name, arguments: args });
  if (res.isError) {
    const text = res.content?.find((c) => c.type === "text");
    throw new Error(text && "text" in text ? text.text : `${name} failed`);
  }
  const data = resultData<T>(res);
  if (data === undefined) throw new Error(`Argus sent no data for ${name}. Try again.`);
  return data;
}

async function loadTranscript(sessionId: string): Promise<Turn[]> {
  const turns: Turn[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < MAX_TRANSCRIPT_PAGES; page++) {
    const res: { turns: Turn[]; next_cursor: string | null } = await call("get_transcript", {
      session_id: sessionId,
      limit: TRANSCRIPT_PAGE,
      ...(cursor ? { cursor } : {}),
    });
    turns.push(...res.turns);
    cursor = res.next_cursor;
    if (!cursor) break;
  }
  return turns;
}

const loadMedia = (sessionId: string) => call<{ video: Media; audio: Media }>("get_session_media", { session_id: sessionId });

// ── Scorecard ───────────────────────────────────────────────────────────────

function startedLabel(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d.toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

function stat(label: string, value: string, sub: string, bad = false) {
  return el("div", { class: bad ? "stat bad" : "stat" }, el("small", {}, label), el("strong", {}, value), el("span", {}, sub));
}

/** Outcome, questions, reply time and flags: the answer to "how did it go?" before any playing. */
function scorecard(s: Summary, markers: Marker[]) {
  const outcomeSub = [s.completion_reason ? titleCase(s.completion_reason) : null, s.duration_sec != null ? `${fmtClock(s.duration_sec)} long` : null];
  const stats = [stat("Outcome", titleCase(s.status), outcomeSub.filter(Boolean).join(" · ") || "—")];
  if (s.questions) {
    const { total, asked } = s.questions;
    stats.push(asked == null
      ? stat("Questions", String(total), "not checked yet")
      : stat("Questions", `${asked}/${total}`, asked === total ? "none missed" : `${total - asked} missed`, asked < total));
  }
  const rt = s.response_time;
  stats.push(stat("Median reply", fmtSec(rt.median_sec), rt.replies ? `${rt.slow} of ${rt.replies} slow` : "no replies"));
  const firstFlag = markers.find((m) => m.kind === "flag");
  const flagSub = firstFlag ? `${firstFlag.label} · ${fmtClock(firstFlag.t)}` : s.flags.length ? "no time given" : "none";
  stats.push(stat("Flags", String(s.flags.length), flagSub, s.flags.length > 0));
  return el("div", { class: "stats" }, ...stats);
}

// ── Rendering ───────────────────────────────────────────────────────────────

function render(s: Summary, turns: Turn[], media: Media, kind: "video" | "audio" | null) {
  const markers = markersOf(s);
  const spans = spansOf(turns);
  const lastTurnEnd = turns.length ? turns[turns.length - 1].t ?? 0 : 0;
  let duration = Math.max(s.duration_sec ?? 0, lastTurnEnd, ...markers.map((m) => m.t), 1);
  let mediaUrl = media?.url ?? null;
  let refreshing = false;
  // The margin is narrow: first names there, the full name is in the header.
  const firstName = (full: string | null, fallback: string) => full?.trim().split(/\s+/)[0] || fallback;
  const name = (t: Turn) => (t.speaker === "candidate" ? firstName(s.candidate, "Candidate") : firstName(s.agent, "Agent"));
  const describe = (m: Marker) => (m.detail ? `${m.label}: ${m.detail}` : m.label);

  // The recording drives the clock. Audio plays through the same controls, unseen.
  const player = kind === "video" ? el("video", { preload: "metadata", playsInline: true })
    : kind === "audio" ? el("audio", { preload: "metadata" }) : null;
  if (player && mediaUrl) player.src = mediaUrl;
  const now = () => player?.currentTime ?? 0;
  const toggle = () => { if (player) void (player.paused ? player.play().catch(() => undefined) : player.pause()); };
  const seek = (sec: number, play = true) => {
    if (!player) return highlight(turnAt(turns, sec), true);
    player.currentTime = Math.max(0, Math.min(duration, sec));
    if (play) void player.play().catch(() => undefined);
  };

  // Header
  const openBtn = el("button", { class: "btn", type: "button", title: "Open this session in Argus at this moment" }, "Open in Argus", icon(ICONS.external));
  openBtn.onclick = () => void app.openLink({ url: now() > 0 ? withMoment(s.url, now()) : s.url });
  const actions = el("div", { class: "actions" }, openBtn);
  if (app.getHostContext()?.availableDisplayModes?.includes("fullscreen")) {
    const label = el("span", {}, "Expand");
    const fsBtn = el("button", { class: "btn", type: "button" }, icon(ICONS.expand), label);
    fsBtn.onclick = async () => {
      const next = app.getHostContext()?.displayMode === "fullscreen" ? "inline" : "fullscreen";
      const { mode } = await app.requestDisplayMode({ mode: next });
      const full = mode === "fullscreen";
      label.textContent = full ? "Collapse" : "Expand";
      fsBtn.firstElementChild!.replaceWith(icon(full ? ICONS.collapse : ICONS.expand));
    };
    actions.append(fsBtn);
  }
  const meta = [s.interview_type ? titleCase(s.interview_type) : null, startedLabel(s.started_at)].filter(Boolean).join(" · ");
  const header = el("header", { class: "head" }, el("div", {}, el("h1", {}, s.candidate ?? "Unknown candidate"), meta ? el("p", {}, meta) : null), actions);

  // Video, with the flag or note being played shown over it
  const moment = el("div", { class: "moment", role: "status" });
  const stage = kind === "video" && player
    ? el("div", { class: "stage" }, player, el("button", { class: "big-play", type: "button", ariaLabel: "Play" }, icon(ICONS.play)), moment)
    : null;
  if (stage) stage.onclick = toggle;

  // Overview strip: who spoke when, the played part solid, flags and notes pinned on top
  const strip = el("div", { class: "strip", title: "Click to jump" });
  const bins = binSpeakers(spans, duration, STRIP_BINS).map((sp) => strip.appendChild(el("i", { class: `bin ${sp ?? "silent"}` })));
  const playhead = strip.appendChild(el("div", { class: "playhead" }));
  const pins: HTMLElement[] = [];
  const placePins = () => {
    pins.splice(0).forEach((p) => p.remove());
    for (const m of markers) {
      const b = el("button", { class: `pin ${m.kind}`, type: "button", title: `${fmtClock(m.t)} · ${describe(m)}`, ariaLabel: `${describe(m)} at ${fmtClock(m.t)}` }, icon(ICONS[m.kind]));
      b.style.left = `${Math.min(100, (m.t / duration) * 100)}%`;
      b.onclick = (e) => { e.stopPropagation(); seek(m.t - MOMENT_LEAD_SEC); };
      strip.append(b);
      pins.push(b);
    }
  };
  placePins();
  strip.onclick = (e) => {
    const r = strip.getBoundingClientRect();
    seek(((e.clientX - r.left) / r.width) * duration);
  };

  const playBtn = el("button", { class: "play", type: "button", disabled: !player }, icon(ICONS.play));
  playBtn.onclick = toggle;
  const clock = el("b", {}, "0:00");
  const total = el("span", {}, ` / ${fmtClock(duration)}`);
  const speedBtn = el("button", { class: "speed mono", type: "button", title: "Playback speed", disabled: !player }, "1×");
  speedBtn.onclick = () => {
    if (!player) return;
    player.playbackRate = SPEEDS[(SPEEDS.indexOf(player.playbackRate) + 1) % SPEEDS.length];
    speedBtn.textContent = `${player.playbackRate}×`;
  };
  const controls = el("div", { class: "controls" }, playBtn, strip, el("span", { class: "clock mono" }, clock, total), speedBtn);

  // Transcript, script style: speaker and time in the margin, flags and notes under the line they fall in
  const script = el("ol", { class: "script" });
  const rows = turns.map((t, i) => {
    const from = turnStart(turns, i), until = i + 1 < turns.length ? turnStart(turns, i + 1) : Infinity;
    const wait = t.reply_wait_sec;
    const margin = el("div", { class: "who" }, el("span", { class: "name" }, name(t)),
      el("span", { class: "mono" }, fmtClock(from)),
      wait != null && wait >= SLOW_SEC ? el("span", { class: "mono slow" }, `${wait.toFixed(1)}s wait`) : null,
      t.interrupted ? el("span", { class: "cut" }, "Interrupted") : null,
    );
    const events = markers.filter((m) => m.t >= from && m.t < until)
      .map((m) => el("div", { class: `event ${m.kind}` }, icon(ICONS[m.kind]), el("span", {}, `${m.label} at ${fmtClock(m.t)}${m.detail ? `: ${m.detail}` : ""}`)));
    const row = el("li", { class: `turn ${t.speaker}` }, margin, el("div", { class: "line" }, el("p", {}, t.text), ...events));
    row.onclick = () => seek(from);
    script.append(row);
    return row;
  });

  let active = -1;
  function highlight(i: number, scroll: boolean) {
    if (i === active || i < 0) return;
    rows.forEach((r, j) => r.classList.toggle("future", j > i));
    rows[active]?.classList.remove("active");
    rows[i]?.classList.add("active");
    active = i;
    const row = rows[i];
    if (scroll && row) {
      // Scroll the transcript only: the iframe page itself grows to fit and must not jump.
      const top = row.offsetTop - script.offsetTop;
      if (top < script.scrollTop || top + row.offsetHeight > script.scrollTop + script.clientHeight) script.scrollTop = top - script.clientHeight / 3;
    }
  }

  let shownMoment: Marker | undefined;
  let wasPlaying: boolean | undefined;
  function tick() {
    const t = now(), playing = !!player && !player.paused;
    clock.textContent = fmtClock(t);
    if (playing !== wasPlaying) {
      wasPlaying = playing;
      playBtn.replaceChildren(icon(playing ? ICONS.pause : ICONS.play));
      playBtn.ariaLabel = playing ? "Pause" : "Play";
      stage?.classList.toggle("playing", playing);
    }
    playhead.style.left = `${Math.min(100, (t / duration) * 100)}%`;
    bins.forEach((b, i) => b.classList.toggle("past", (i / bins.length) * duration <= t));
    highlight(turnAt(turns, t), true);
    const m = markers.find((x) => t >= x.t - 0.5 && t < x.t + MOMENT_SHOW_SEC);
    if (m !== shownMoment) {
      shownMoment = m;
      if (m) moment.replaceChildren(icon(ICONS[m.kind]), el("span", {}, describe(m)), el("span", { class: "mono" }, fmtClock(m.t)));
      moment.className = m ? `moment on ${m.kind}` : "moment";
    }
  }

  // Tell the model where the user is, so "why is this slow?" needs no explaining.
  let contextTimer: ReturnType<typeof setTimeout> | undefined;
  const shareMoment = () => {
    if (!player || !app.getHostCapabilities()?.updateModelContext) return;
    clearTimeout(contextTimer);
    contextTimer = setTimeout(() => {
      const turn = turns[turnAt(turns, player.currentTime)];
      const where = turn ? `, turn ${turn.n} (${turn.speaker})` : "";
      void app.updateModelContext({
        content: [{ type: "text", text: `The user is looking at Argus session ${s.id} at ${fmtClock(player.currentTime)}${where} in the session player.` }],
      }).catch(() => undefined);
    }, CONTEXT_DEBOUNCE_MS);
  };

  if (player) {
    for (const ev of ["play", "pause", "timeupdate", "seeked", "ended"]) player.addEventListener(ev, tick);
    // timeupdate fires only a few times a second; keep the playhead smooth while playing.
    const frame = () => { if (!player.paused) tick(); requestAnimationFrame(frame); };
    requestAnimationFrame(frame);
    player.addEventListener("loadedmetadata", () => {
      if (Number.isFinite(player.duration) && player.duration > duration) {
        duration = player.duration;
        total.textContent = ` / ${fmtClock(duration)}`;
        placePins();
      }
    });
    player.addEventListener("pause", shareMoment);
    player.addEventListener("seeked", shareMoment);
    // Links expire: fetch a fresh one once and carry on from the same moment.
    player.addEventListener("error", async () => {
      if (refreshing) return;
      refreshing = true;
      try {
        const fresh = await loadMedia(s.id);
        const next = (kind === "video" ? fresh.video : fresh.audio)?.url;
        if (!next || next === mediaUrl) return;
        const at = player.currentTime;
        mediaUrl = next;
        player.src = next;
        player.currentTime = at;
      } catch {
        /* keep the error the player shows */
      } finally {
        refreshing = false;
      }
    });
  }

  const main = el("div", { class: "main" },
    header,
    scorecard(s, markers),
    stage ?? (player ? null : el("p", { class: "message inset" }, "No recording for this session; the transcript still jumps to each moment.")),
    kind === "audio" ? player : null,
    controls,
  );
  root.replaceChildren(el("section", { class: "app" }, main, turns.length ? script : el("p", { class: "message inset" }, "This session has no transcript.")));
  highlight(0, false);
  tick();
}

// ── Lifecycle ───────────────────────────────────────────────────────────────

let started: string | null = null;
let pending: Promise<[Turn[], { video: Media; audio: Media }]> | null = null;

/** Starts fetching as soon as the session id is known (tool input), before the result lands. */
function fetchFor(sessionId: string) {
  if (started !== sessionId) {
    started = sessionId;
    pending = Promise.all([loadTranscript(sessionId), loadMedia(sessionId).catch(() => ({ video: null, audio: null }))]);
  }
  return pending!;
}

app.ontoolinput = ({ arguments: args }) => {
  const id = args?.session_id;
  if (typeof id === "string") void fetchFor(id).catch(() => undefined);
};

app.ontoolresult = async (result) => {
  const summary = result.isError ? undefined : resultData<Summary>(result);
  if (!summary) return showMessage("Argus couldn't load this session.");
  showMessage("Loading the transcript and recording…");
  try {
    const [turns, media] = await fetchFor(summary.id);
    const kind = media.video ? "video" : media.audio ? "audio" : null;
    render(summary, turns, media.video ?? media.audio, kind);
  } catch (e) {
    showMessage(e instanceof Error ? e.message : "Argus couldn't load this session.");
  }
};

app.onhostcontextchanged = applyContext;

showMessage("Waiting for the session…");
app.connect().then(() => applyContext(app.getHostContext()), () => showMessage("This host can't show the session player."));
