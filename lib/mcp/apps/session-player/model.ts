// What the session player shows, worked out from get_session and get_transcript
// results. Pure, so it's tested without a browser or host.

import { ISSUES } from "../../../issues";

export type Flag = { type: string; t: number | null };
export type Note = { id: string; author: string | null; note: string; t: number | null; resolved: boolean };
export type Summary = {
  id: string;
  candidate: string | null;
  agent: string | null;
  interview_type: string | null;
  status: string;
  completion_reason: string | null;
  started_at: string | null;
  duration_sec: number | null;
  questions: { total: number; asked: number | null } | null;
  response_time: { replies: number; median_sec: number | null; slow: number };
  flags: Flag[];
  notes: Note[];
  url: string;
};
export type Turn = { n: number; speaker: "candidate" | "agent"; t: number | null; text: string; interrupted: boolean; reply_wait_sec?: number };
export type Media = { url: string; expires_in_sec: number } | null;
export type Marker = { t: number; kind: "flag" | "note"; label: string; detail: string };
/** A stretch of the call for the overview strip: who was speaking, or nobody. */
export type Span = { from: number; to: number; speaker: Turn["speaker"] | null };

/** When turn i starts: the previous turn's time (a turn's `t` is when it ended), or 0. */
export const turnStart = (turns: Turn[], i: number) => (i <= 0 ? 0 : turns[i - 1].t ?? 0);

/** The turn playing at `sec`: the first that hasn't ended yet, else the last. */
export function turnAt(turns: Turn[], sec: number): number {
  const i = turns.findIndex((t) => (t.t ?? 0) > sec);
  return i === -1 ? turns.length - 1 : i;
}

/** A flag type as people read it: the issue's label when it has one, else the type in sentence case. */
export function flagName(type: string): string {
  const issue = ISSUES.find((i) => i.key === type);
  if (issue) return issue.label;
  const words = type.replace(/[_-]+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Flags and notes pinned to a moment, in time order; ones without a time are left out. */
export function markersOf(s: Summary): Marker[] {
  const out: Marker[] = [];
  for (const f of s.flags) if (f.t != null) out.push({ t: f.t, kind: "flag", label: flagName(f.type), detail: "" });
  for (const n of s.notes) if (n.t != null) out.push({ t: n.t, kind: "note", label: n.author ? `Note by ${n.author}` : "Note", detail: n.note });
  return out.sort((a, b) => a.t - b.t);
}

/**
 * Who spoke when. A turn runs from the previous turn's time to its own; when
 * it is a reply with a known wait, the first part of that is silence.
 */
export function spansOf(turns: Turn[]): Span[] {
  const out: Span[] = [];
  turns.forEach((t, i) => {
    const from = turnStart(turns, i), to = t.t ?? from;
    const speechFrom = Math.min(to, from + (t.reply_wait_sec ?? 0));
    if (speechFrom > from) out.push({ from, to: speechFrom, speaker: null });
    if (to > speechFrom) out.push({ from: speechFrom, to, speaker: t.speaker });
  });
  return out;
}

/** The speaker for each of `bins` equal slices of the call: whoever spoke most of it, or null for silence. */
export function binSpeakers(spans: Span[], duration: number, bins: number): (Turn["speaker"] | null)[] {
  const width = duration / bins;
  return Array.from({ length: bins }, (_, b) => {
    const from = b * width, to = from + width;
    const talk = { agent: 0, candidate: 0 };
    for (const sp of spans) if (sp.speaker) talk[sp.speaker] += Math.max(0, Math.min(to, sp.to) - Math.max(from, sp.from));
    const most = talk.agent >= talk.candidate ? "agent" : "candidate";
    return talk[most] >= width / 3 ? most : null;
  });
}

type ToolResultLike = { structuredContent?: unknown; content?: { type: string; text?: string }[] };

/**
 * A tool result's data. Some hosts hand an app only the result's `content`, so
 * when `structuredContent` is missing this reads the JSON Argus puts on the last
 * line of its text block (after the summary; see encode in lib/mcp/define.ts).
 * Hosts may add text blocks of their own (Claude Code turns resource links into
 * "[Resource link: …]" lines ahead of it), so every text block is tried, last first.
 */
export function resultData<T>(res: ToolResultLike): T | undefined {
  if (res.structuredContent && typeof res.structuredContent === "object") return res.structuredContent as T;
  const texts = (res.content ?? []).filter((c) => c.type === "text" && c.text).map((c) => c.text!);
  for (const text of texts.reverse()) {
    const data = parseLastLine(text);
    if (data) return data as T;
  }
  return undefined;
}

function parseLastLine(text: string): object | undefined {
  try {
    const data: unknown = JSON.parse(text.slice(text.lastIndexOf("\n") + 1));
    return data && typeof data === "object" ? data : undefined;
  } catch {
    return undefined;
  }
}
