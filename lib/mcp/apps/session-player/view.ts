// The session player: an MCP App view shown in the conversation for get_session.
// It runs in the host's sandboxed iframe and reaches Argus only through the host
// (callServerTool), so it carries no credentials of its own.
//
// get_session's result gives the outline (flags, notes, reply times); the view
// then pages the transcript with get_transcript and asks get_session_media for
// short-lived recording links. Times are seconds from the session's start, which
// is also where the recording starts (as in the dashboard replay).

import { App, applyDocumentTheme, applyHostFonts, applyHostStyleVariables, type McpUiHostContext } from "@modelcontextprotocol/ext-apps";
import type { CallToolResult } from "@modelcontextprotocol/server";
import { fmtClock, SLOW_SEC, VERY_SLOW_SEC } from "../../../response-time";
import { markersOf, resultData, turnAt, turnStart, type Media, type Summary, type Turn } from "./model";
import { withMoment } from "../../../moments";
import { titleCase } from "../../../format";

/** Pages of get_transcript to read at most (200 turns each). */
const MAX_TRANSCRIPT_PAGES = 10;
const TRANSCRIPT_PAGE = 200;
/** Quiet time after a pause or seek before telling the model where the user is. */
const CONTEXT_DEBOUNCE_MS = 800;

const app = new App({ name: "Argus session player", version: "0.1.0" });
const root = document.getElementById("root")!;

// ── DOM helpers ─────────────────────────────────────────────────────────────

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> & { class?: string } = {}, ...kids: (Node | string | null)[]) {
  const { class: cls, ...rest } = props;
  const node = Object.assign(document.createElement(tag), rest);
  if (cls) node.className = cls;
  for (const k of kids) if (k != null) node.append(k);
  return node;
}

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

const speakerName = (s: Summary, t: Turn) => (t.speaker === "candidate" ? s.candidate ?? "Candidate" : "Agent");

// ── Rendering ───────────────────────────────────────────────────────────────

function render(s: Summary, turns: Turn[], media: Media, kind: "video" | "audio" | null) {
  const markers = markersOf(s, turns);
  const lastTurnEnd = turns.length ? turns[turns.length - 1].t ?? 0 : 0;
  let duration = Math.max(s.duration_sec ?? 0, lastTurnEnd, ...markers.map((m) => m.t), 1);
  let mediaUrl = media?.url ?? null;
  let refreshing = false;

  const player = kind === "video"
    ? el("video", { controls: true, preload: "metadata", playsInline: true, class: "media" })
    : kind === "audio" ? el("audio", { controls: true, preload: "metadata", class: "media audio" }) : null;
  if (player && mediaUrl) player.src = mediaUrl;

  const seek = (sec: number, play = true) => {
    if (!player) return highlight(turnAt(turns, sec), true);
    player.currentTime = Math.max(0, sec);
    if (play) void player.play().catch(() => undefined);
  };

  // Header
  const outcome = [titleCase(s.status), s.completion_reason, s.duration_sec != null ? fmtClock(s.duration_sec) : null].filter(Boolean).join(" · ");
  const actions = el("div", { class: "actions" });
  const openBtn = el("button", { class: "ghost", type: "button", title: "Open this session in Argus" }, "Open in Argus");
  openBtn.onclick = () => void app.openLink({ url: player && player.currentTime > 0 ? withMoment(s.url, player.currentTime) : s.url });
  actions.append(openBtn);
  if (app.getHostContext()?.availableDisplayModes?.includes("fullscreen")) {
    const fsBtn = el("button", { class: "ghost", type: "button" }, "Expand");
    fsBtn.onclick = async () => {
      const next = app.getHostContext()?.displayMode === "fullscreen" ? "inline" : "fullscreen";
      const { mode } = await app.requestDisplayMode({ mode: next });
      fsBtn.textContent = mode === "fullscreen" ? "Collapse" : "Expand";
    };
    actions.append(fsBtn);
  }
  const header = el("header", {}, el("div", {}, el("h1", {}, s.candidate ?? "Unknown candidate"), el("p", { class: "muted" }, outcome)), actions);

  // Timeline
  const track = el("div", { class: "track", title: "Click to jump" });
  const playhead = el("div", { class: "playhead" });
  const placeMarkers = () => {
    track.querySelectorAll(".marker").forEach((m) => m.remove());
    for (const m of markers) {
      const b = el("button", { class: `marker ${m.kind}`, type: "button", title: `${m.label} · ${fmtClock(m.t)}` });
      b.style.left = `${Math.min(100, (m.t / duration) * 100)}%`;
      b.setAttribute("aria-label", `${m.label} at ${fmtClock(m.t)}`);
      b.onclick = (e) => { e.stopPropagation(); seek(m.t); };
      track.append(b);
    }
  };
  track.append(playhead);
  track.onclick = (e) => {
    const r = track.getBoundingClientRect();
    seek(((e.clientX - r.left) / r.width) * duration);
  };
  placeMarkers();
  const legend = el("div", { class: "legend muted" },
    ...(["flag", "note", "slow"] as const)
      .filter((k) => markers.some((m) => m.kind === k))
      .map((k) => el("span", {}, el("i", { class: `dot ${k}` }), { flag: "Flag", note: "Note", slow: `Reply ≥ ${SLOW_SEC}s` }[k])),
  );

  // Transcript
  const list = el("ol", { class: "turns" });
  const rows = turns.map((t, i) => {
    const wait = t.reply_wait_sec;
    const badges = [
      wait != null && wait >= SLOW_SEC ? el("span", { class: `badge ${wait >= VERY_SLOW_SEC ? "very-slow" : "slow"}` }, `${wait.toFixed(1)}s wait`) : null,
      t.interrupted ? el("span", { class: "badge" }, "Interrupted") : null,
    ];
    const ask = el("button", { class: "ask ghost", type: "button", title: "Ask about this moment in the chat" }, "Ask");
    ask.onclick = (e) => {
      e.stopPropagation();
      // Points at the turn instead of quoting it: what the candidate said is
      // untrusted, so it reaches the model through get_transcript, as data.
      void app.sendMessage({
        role: "user",
        content: [{ type: "text", text: `In Argus session ${s.id}, look at turn ${t.n} (${fmtClock(turnStart(turns, i))}). What happened at this moment?` }],
      });
    };
    const row = el("li", { class: `turn ${t.speaker}` },
      el("span", { class: "time mono" }, fmtClock(turnStart(turns, i))),
      el("div", { class: "body" }, el("div", { class: "who" }, speakerName(s, t), ...badges), el("p", {}, t.text)),
      ask,
    );
    row.onclick = () => seek(turnStart(turns, i));
    list.append(row);
    return row;
  });

  let active = -1;
  function highlight(i: number, scroll: boolean) {
    if (i === active || i < 0) return;
    rows[active]?.classList.remove("active");
    rows[i]?.classList.add("active");
    active = i;
    const row = rows[i];
    if (scroll && row) {
      // Scroll the list only: the iframe page itself grows to fit and must not jump.
      const top = row.offsetTop - list.offsetTop;
      if (top < list.scrollTop || top + row.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = top - list.clientHeight / 3;
    }
  }

  // Tell the model where the user is, so "why is this slow?" needs no explaining.
  let contextTimer: ReturnType<typeof setTimeout> | undefined;
  const shareMoment = () => {
    if (!player || !app.getHostCapabilities()?.updateModelContext) return;
    clearTimeout(contextTimer);
    contextTimer = setTimeout(() => {
      const i = turnAt(turns, player.currentTime);
      const turn = turns[i];
      const where = turn ? `, turn ${turn.n} (${turn.speaker})` : "";
      void app.updateModelContext({
        content: [{ type: "text", text: `The user is looking at Argus session ${s.id} at ${fmtClock(player.currentTime)}${where} in the session player.` }],
      }).catch(() => undefined);
    }, CONTEXT_DEBOUNCE_MS);
  };

  if (player) {
    player.addEventListener("timeupdate", () => {
      playhead.style.left = `${Math.min(100, (player.currentTime / duration) * 100)}%`;
      highlight(turnAt(turns, player.currentTime), true);
    });
    player.addEventListener("loadedmetadata", () => {
      if (Number.isFinite(player.duration) && player.duration > duration) {
        duration = player.duration;
        placeMarkers();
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

  root.replaceChildren(
    header,
    player ?? el("p", { class: "message" }, "No recording for this session; the transcript still jumps to each moment."),
    el("div", { class: "timeline" }, track, legend),
    turns.length ? list : el("p", { class: "message" }, "This session has no transcript."),
  );
  highlight(0, false);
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
