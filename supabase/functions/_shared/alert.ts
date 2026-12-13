// Session alerts: what Slack, email and webhooks say when a session needs a
// look. One format for every channel, written for the QA reviewer who opens it:
// who, what happened, when in the call, and a link straight to the session.
//
// Shared by the analyze Edge Function (real alerts) and the Next.js app (test
// sends), so it must stay dependency-free and valid in both Node and Deno.

/**
 * What a channel can be alerted about, in display order. `label` names the row;
 * `detail` is its tooltip; `needs` is the agent profile setting the event comes
 * from, so it is offered only when that is on.
 */
export const NOTIFY_EVENTS = [
  { key: "missed_questions", label: "Questions missed", detail: "Completed, but a fixed question was never asked", needs: "coverage" },
  { key: "closed_early", label: "Tried to close early", detail: "The agent tried to wrap up with something unfinished and was sent back", needs: "completion" },
  { key: "abandoned", label: "Not completed", detail: "Session abandoned or not completed cleanly", needs: null },
  { key: "proctoring", label: "Proctoring flag", detail: "Vision proctoring flagged the person on camera", needs: null },
] as const;

export type NotifyKey = (typeof NOTIFY_EVENTS)[number]["key"];
export type NotifyOn = Record<NotifyKey, boolean>;

/** For a channel that hasn't chosen. Closed early is off: the agent recovers from most attempts. */
export const DEFAULT_NOTIFY_ON: NotifyOn = { missed_questions: true, closed_early: false, abandoned: true, proctoring: true };

/** A channel's stored choices over the defaults; keys from older versions are dropped. */
export function notifyOn(stored: unknown): NotifyOn {
  const v = (typeof stored === "object" && stored !== null ? stored : {}) as Record<string, unknown>;
  const out = { ...DEFAULT_NOTIFY_ON };
  for (const k of Object.keys(out) as NotifyKey[]) if (typeof v[k] === "boolean") out[k] = v[k] as boolean;
  return out;
}

export type Alert = {
  /** The person on the call, if known. */
  name: string | null;
  /** The agent profile's words, lower case: "candidate", "interview". */
  terms: { person: string; conversation: string };
  roomName: string;
  status: string;
  interviewType?: string | null;
  startedAt?: string | null;
  durationSec?: number | null;
  /** Why this alert fired; a reason is null when it isn't part of this alert. */
  /** Completed, but these fixed questions were never asked. */
  coverage: { missing: string[] } | null;
  /** Each time the agent tried to close too early and was sent back. */
  closedEarly: { atSec: number | null }[] | null;
  notCompleted: { reason: string } | null;
  proctoring: { type: string; atSec: number | null }[] | null;
  dashboardUrl: string | null;
  livekitUrl: string | null;
  /** A sample sent from Settings → Integrations. */
  test?: boolean;
};

const MAX_ITEMS = 5;
const MAX_QUESTION = 280;

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const words = (s: string) => cap(s.replace(/_/g, " ").trim());
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Seconds into the call as m:ss (h:mm:ss past an hour). */
export function clock(sec: number): string {
  const t = Math.max(0, Math.round(sec));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = String(t % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

/** A call's length: "45s", "21m 50s", "1h 05m". */
export function length(sec: number): string {
  const t = Math.max(0, Math.round(sec));
  if (t < 60) return `${t}s`;
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  return h ? `${h}h ${String(m).padStart(2, "0")}m` : `${m}m ${String(t % 60).padStart(2, "0")}s`;
}

/** "vision_multiple_faces" → "Multiple faces". */
const flagLabel = (type: string) => words(type.replace(/^vision_/, ""));

/** Proctoring flags grouped by type, in order of first occurrence. */
function proctoringGroups(flags: NonNullable<Alert["proctoring"]>) {
  const groups = new Map<string, number[]>();
  for (const f of flags) {
    const at = groups.get(f.type) ?? [];
    if (f.atSec != null) at.push(f.atSec);
    groups.set(f.type, at);
  }
  return [...groups].map(([type, at]) => ({
    label: flagLabel(type),
    count: flags.filter((f) => f.type === type).length,
    times: at.sort((a, b) => a - b).map(clock),
  }));
}

const who = (a: Alert) => a.name?.trim() || `Unknown ${a.terms.person}`;

/** One line on why the alert fired, e.g. "4 proctoring flags, 2 issues". */
export function alertSummary(a: Alert): string {
  const parts: string[] = [];
  if (a.proctoring?.length) parts.push(plural(a.proctoring.length, "proctoring flag"));
  if (a.coverage?.missing.length) parts.push(`${plural(a.coverage.missing.length, "question")} not asked`);
  if (a.closedEarly?.length) parts.push(`tried to close early${a.closedEarly.length > 1 ? ` ${a.closedEarly.length} times` : ""}`);
  if (a.notCompleted) parts.push("not completed cleanly");
  return parts.join(", ") || "needs review";
}

export function alertSubject(a: Alert): string {
  return `${a.test ? "[Test] " : ""}${who(a)}: ${alertSummary(a)}`;
}

/** Status, type, length: the facts line under the name. */
function facts(a: Alert): string[] {
  const out = [`${cap(a.terms.conversation)} ${a.status}`];
  if (a.interviewType) out.push(words(a.interviewType));
  if (a.durationSec != null) out.push(length(a.durationSec));
  return out;
}

// ── Plain text (email, webhook summary) ─────────────────────────────────────

type Section = { title: string; lines: string[] };

function sections(a: Alert): Section[] {
  const out: Section[] = [];
  if (a.proctoring?.length) {
    out.push({
      title: `Proctoring: ${plural(a.proctoring.length, "flag")}`,
      lines: proctoringGroups(a.proctoring).map((g) =>
        `${g.label}, ${g.count === 1 ? "once" : `${g.count} times`}${g.times.length ? ` at ${g.times.slice(0, 8).join(", ")}${g.times.length > 8 ? ", …" : ""} into the call` : ""}`),
    });
  }
  if (a.coverage?.missing.length) {
    const { missing } = a.coverage;
    out.push({
      title: `Questions not asked: ${missing.length}`,
      lines: missing.slice(0, MAX_ITEMS).map((q) => clip(q, MAX_QUESTION))
        .concat(missing.length > MAX_ITEMS ? [`and ${missing.length - MAX_ITEMS} more`] : []),
    });
  }
  if (a.closedEarly?.length) {
    const times = a.closedEarly.flatMap((c) => (c.atSec != null ? [clock(c.atSec)] : []));
    out.push({
      title: `Tried to close early: ${a.closedEarly.length === 1 ? "once" : `${a.closedEarly.length} times`}`,
      lines: [`Sent back to finish${times.length ? ` at ${times.join(", ")} into the call` : ""}`],
    });
  }
  if (a.notCompleted) out.push({ title: "Not completed cleanly", lines: [`Reason: ${a.notCompleted.reason.replace(/_/g, " ")}`] });
  return out;
}

export function alertText(a: Alert): string {
  const lines = [a.test ? "Test alert with sample data" : null, who(a), facts(a).join(" · "), ""];
  for (const s of sections(a)) lines.push(s.title, ...s.lines.map((l) => `- ${l}`), "");
  if (a.dashboardUrl) lines.push(`Open in Argus: ${a.dashboardUrl}`);
  if (a.livekitUrl) lines.push(`LiveKit session: ${a.livekitUrl}`);
  lines.push(`Room: ${a.roomName}`);
  return lines.filter((l) => l !== null).join("\n");
}

// ── Slack (Block Kit) ───────────────────────────────────────────────────────

/** Slack mrkdwn treats &, < and > as syntax. */
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const mrkdwn = (text: string) => ({ type: "mrkdwn", text });
const link = (url: string, label: string) => `<${url}|${label}>`;

/** Slack renders this in each reader's own timezone. */
function slackTime(iso: string): string {
  const epoch = Math.floor(new Date(iso).getTime() / 1000);
  return Number.isFinite(epoch) ? `<!date^${epoch}^{date_short_pretty}, {time}|${iso}>` : "";
}

export function alertSlack(a: Alert): { text: string; blocks: unknown[] } {
  const blocks: unknown[] = [];
  if (a.test) blocks.push({ type: "context", elements: [mrkdwn("Test alert with sample data")] });
  blocks.push({ type: "header", text: { type: "plain_text", text: clip(who(a), 150), emoji: false } });

  const meta = facts(a).map(esc);
  if (a.startedAt) meta.push(slackTime(a.startedAt));
  blocks.push({ type: "context", elements: [mrkdwn(meta.filter(Boolean).join("  ·  "))] });

  for (const s of sections(a)) {
    blocks.push({ type: "divider" });
    blocks.push({ type: "section", text: mrkdwn([`*${esc(s.title)}*`, ...s.lines.map((l) => `• ${esc(l)}`)].join("\n")) });
  }

  const links = [a.dashboardUrl && link(a.dashboardUrl, "Open in Argus"), a.livekitUrl && link(a.livekitUrl, "LiveKit session")].filter(Boolean);
  blocks.push({ type: "divider" });
  if (links.length) blocks.push({ type: "section", text: mrkdwn(links.join("   |   ")) });
  blocks.push({ type: "context", elements: [mrkdwn(`Room \`${esc(a.roomName)}\``)] });

  return { text: alertSubject(a), blocks };
}

/** Body for the generic webhook integration. */
export function alertWebhook(a: Alert, sessionId: string) {
  return {
    event: "argus.session.alert",
    session_id: sessionId,
    candidate_name: a.name,
    room_name: a.roomName,
    status: a.status,
    dashboard_url: a.dashboardUrl,
    livekit_url: a.livekitUrl,
    subject: alertSubject(a),
    summary: alertText(a),
  };
}

/** A realistic sample for the Settings → Integrations test buttons. */
export function sampleAlert(terms: Alert["terms"], dashboardUrl: string | null): Alert {
  return {
    name: "Test Person",
    terms,
    roomName: "argus_test_room",
    status: "completed",
    interviewType: "technical",
    startedAt: new Date().toISOString(),
    durationSec: 1124,
    coverage: { missing: ["Describe a time you had to deliver under a tight deadline."] },
    closedEarly: [{ atSec: 803.2 }],
    notCompleted: null,
    proctoring: [
      { type: "vision_multiple_faces", atSec: 345.9 },
      { type: "vision_multiple_faces", atSec: 436.6 },
      { type: "vision_device_detected", atSec: 512.2 },
    ],
    dashboardUrl,
    livekitUrl: null,
    test: true,
  };
}
