// What the session player shows, worked out from get_session and get_transcript
// results. Pure, so it's tested without a browser or host.

import { titleCase } from "../../../format";
import { SLOW_SEC } from "../../../response-time";

export type Flag = { type: string; t: number | null };
export type Note = { id: string; author: string | null; note: string; t: number | null; resolved: boolean };
export type Summary = {
  id: string;
  candidate: string | null;
  status: string;
  completion_reason: string | null;
  duration_sec: number | null;
  flags: Flag[];
  notes: Note[];
  url: string;
};
export type Turn = { n: number; speaker: "candidate" | "agent"; t: number | null; text: string; interrupted: boolean; reply_wait_sec?: number };
export type Media = { url: string; expires_in_sec: number } | null;
export type Marker = { t: number; kind: "flag" | "note" | "slow"; label: string };

/** When turn i starts: the previous turn's time (a turn's `t` is when it ended), or 0. */
export const turnStart = (turns: Turn[], i: number) => (i <= 0 ? 0 : turns[i - 1].t ?? 0);

/** The turn playing at `sec`: the first that hasn't ended yet, else the last. */
export function turnAt(turns: Turn[], sec: number): number {
  const i = turns.findIndex((t) => (t.t ?? 0) > sec);
  return i === -1 ? turns.length - 1 : i;
}

export function markersOf(s: Summary, turns: Turn[]): Marker[] {
  const out: Marker[] = [];
  for (const f of s.flags) if (f.t != null) out.push({ t: f.t, kind: "flag", label: titleCase(f.type) });
  for (const n of s.notes) if (n.t != null) out.push({ t: n.t, kind: "note", label: `Note${n.author ? ` by ${n.author}` : ""}: ${n.note}` });
  turns.forEach((t, i) => {
    if (t.reply_wait_sec != null && t.reply_wait_sec >= SLOW_SEC) out.push({ t: turnStart(turns, i), kind: "slow", label: `Slow reply: ${t.reply_wait_sec.toFixed(1)}s` });
  });
  return out.sort((a, b) => a.t - b.t);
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
