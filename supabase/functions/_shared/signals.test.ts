// Run: deno test supabase/functions/_shared/
import { assertEquals } from "jsr:@std/assert@1";
import { PRESETS } from "./agent-profile.ts";
import { closedEarlyCalls, talkOvers, type SpokenTurn } from "./signals.ts";

// Sia's reply when its review sends it back (its _revisit_instructions), wrap-up only and with a question left.
const TAIL = "\n\nAsk only these items, naturally and one at a time, and ask each one only once. If the candidate declines, says they already answered, or still cannot answer, accept that and move on without repeating the question. Do not ask any other question again, and do not tell the candidate that a review happened or that anything was missed. Every other predefined question is already finished, including any the candidate could not answer. Do not go back to them.\n\nWhen you are done, call `complete_interview` again to wrap up.";
const SENT_BACK = "A quick review found items to finish before closing.\n\nThen ask exactly once: \"Before we close, is there anything else you'd like to add?\"" + TAIL;
const NOT_ASKED = "A quick review found items to finish before closing.\n\nThese predefined questions were not asked yet. Ask them now:\n- Why this role?" + TAIL;

Deno.test("closed early: every completion call that sent the agent back", () => {
  const calls = [
    { name: "complete_interview", output: NOT_ASKED, at: 1 },
    { name: "handle_out_of_context", output: null, at: 2 },
    { name: "complete_interview", output: SENT_BACK, at: 3 },
    { name: "complete_interview", output: null, at: 4 },
  ];
  assertEquals(closedEarlyCalls(PRESETS.sia, calls).map((c) => c.at), [1, 3]);
});

Deno.test("closed early: nothing for a profile without a completion tool", () => {
  assertEquals(closedEarlyCalls(PRESETS.generic, [{ name: "complete_interview", output: NOT_ASKED }]), []);
});

const turn = (key: string, role: SpokenTurn["role"], from: number, interrupted = false): SpokenTurn => ({ key, role, from, interrupted });

Deno.test("talk-over: the agent jumps into a pause and the person carries on (a real Sia session)", () => {
  // "Okay. So first," … 1.8 s … Sia: "Could you please continue with your" — the candidate resumes 0.4 s in.
  const turns = [turn("u1", "user", 1131.7), turn("a1", "assistant", 1135.3, true), turn("u2", "user", 1135.7)];
  assertEquals(talkOvers(turns), [{ key: "a1", personKey: "u2", at: 1135.3 }]);
});

Deno.test("talk-over: the person had just started when the agent spoke over them", () => {
  const turns = [turn("u1", "user", 14.6), turn("a1", "assistant", 15, true)];
  assertEquals(talkOvers(turns), [{ key: "a1", personKey: "u1", at: 15 }]);
});

Deno.test("talk-over: not flagged for normal turn-taking, a deliberate interruption or an agent that kept going", () => {
  const turns = [
    turn("u1", "user", 0),
    turn("a1", "assistant", 6.5),
    // the person interrupts 3 s into the agent's turn to answer early
    turn("a2", "assistant", 20, true),
    turn("u2", "user", 23),
    // speech at the same moment, but the agent wasn't cut short (e.g. its greeting over a "yes")
    turn("u3", "user", 49.6),
    turn("a3", "assistant", 50),
  ];
  assertEquals(talkOvers(turns), []);
});
