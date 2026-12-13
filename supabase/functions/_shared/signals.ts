// Behaviour signals read straight from what the agent did, no LLM: each is
// saved as a flag at the moment it happened, so it shows on the timeline, in
// the flag list and in the counts like any tool flag.
//
//   closed_early  the completion tool sent the agent back: it tried to close
//                 with something unfinished (a question left, the wrap-up).
//   talked_over   the agent started speaking while the person was still
//                 talking, or jumped into their pause and was cut short as
//                 they carried on.
//
// Shared by the analyze Edge Function and the app, so it must stay
// dependency-free and valid in both Node and Deno.

import { completionSucceeded, type AgentProfile } from "./agent-profile.ts";

export const SIGNAL_FLAGS = { closedEarly: "closed_early", talkedOver: "talked_over" } as const;

/** Completion-tool calls that didn't complete: each one an attempt to close too early. */
export function closedEarlyCalls<C extends { name: string; output: unknown }>(p: AgentProfile, calls: C[]): C[] {
  const tool = p.completion?.tool;
  return tool ? calls.filter((c) => c.name === tool && !completionSucceeded(p, c.name, c.output)) : [];
}

/** One spoken turn, times in epoch seconds. */
export type SpokenTurn = { key: string; role: "user" | "assistant"; from: number; to: number; interrupted: boolean };

export type TalkOver = {
  /** The agent turn's key. */
  key: string;
  /** When the agent started speaking (epoch seconds). */
  at: number;
  /** overlap: the person was mid-sentence; cut_in: they had paused and carried on. */
  kind: "overlap" | "cut_in";
};

export const TALK_OVER_RULES = {
  /** The person kept speaking at least this long after the agent started. */
  minOverlapSec: 0.3,
  /** An interrupted agent turn counts as a cut-in when the person resumed within this many seconds of it. */
  resumeWithinSec: 1,
};

/**
 * Agent turns that talked over the person. A person deliberately interrupting
 * the agent a few seconds into its turn is not flagged: they started after it
 * and outside the resume window.
 */
export function talkOvers(turns: SpokenTurn[], rules = TALK_OVER_RULES): TalkOver[] {
  const person = turns.filter((t) => t.role === "user");
  const out: TalkOver[] = [];
  for (const a of turns) {
    if (a.role !== "assistant") continue;
    const overlap = person.some((u) => u.from < a.from && u.to - a.from >= rules.minOverlapSec);
    const cutIn = a.interrupted && person.some((u) => u.from >= a.from && u.from - a.from <= rules.resumeWithinSec);
    if (overlap || cutIn) out.push({ key: a.key, at: a.from, kind: overlap ? "overlap" : "cut_in" });
  }
  return out;
}
