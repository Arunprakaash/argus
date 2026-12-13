// Behaviour signals read straight from what the agent did, no LLM: each is
// saved as a flag at the moment it happened, so it shows on the timeline, in
// the flag list and in the counts like any tool flag.
//
//   closed_early  the completion tool sent the agent back: it tried to close
//                 with something unfinished (a question left, the wrap-up).
//   talked_over   the agent started speaking at the same moment as the
//                 person and was cut short as they carried on.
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
export type SpokenTurn = { key: string; role: "user" | "assistant"; from: number; interrupted: boolean };

export type TalkOver = {
  /** The agent turn's key. */
  key: string;
  /** The person's turn the agent talked over. */
  personKey: string;
  /** When the agent started speaking (epoch seconds). */
  at: number;
};

export const TALK_OVER_RULES = {
  /** The person started speaking within this many seconds of the agent starting, either side. */
  withinSec: 1,
};

/**
 * Agent turns that talked over the person: the agent started speaking within a
 * moment of the person (just before or after them) and was cut short as they
 * carried on. Only start times are compared, and only interrupted agent turns
 * count: LiveKit's end-of-speech times for the person often run long, so
 * "still speaking when the agent started" would flag ordinary turn-taking.
 * A person interrupting the agent a few seconds into its turn is not flagged.
 */
export function talkOvers(turns: SpokenTurn[], rules = TALK_OVER_RULES): TalkOver[] {
  const person = turns.filter((t) => t.role === "user");
  return turns.flatMap((a) => {
    if (a.role !== "assistant" || !a.interrupted) return [];
    const u = person.find((u) => Math.abs(u.from - a.from) <= rules.withinSec);
    return u ? [{ key: a.key, personKey: u.key, at: a.from }] : [];
  });
}
