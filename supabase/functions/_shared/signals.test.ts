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

const turn = (key: string, role: SpokenTurn["role"], from: number, to: number, interrupted = false): SpokenTurn => ({ key, role, from, to, interrupted });

Deno.test("talk-over: the agent jumps into a pause and the person carries on (a real Sia session)", () => {
  // "Okay. So first," … 1.8 s … Sia: "Could you please continue with your" — the candidate resumes 0.4 s in.
  const turns = [turn("u1", "user", 1131.7, 1132.5), turn("a1", "assistant", 1135.3, 1137.5, true), turn("u2", "user", 1135.7, 1139.1)];
  assertEquals(talkOvers(turns), [{ key: "a1", at: 1135.3, kind: "cut_in" }]);
});

Deno.test("talk-over: the agent starts while the person is mid-sentence", () => {
  const turns = [turn("u1", "user", 10, 20), turn("a1", "assistant", 15, 18)];
  assertEquals(talkOvers(turns), [{ key: "a1", at: 15, kind: "overlap" }]);
});

Deno.test("talk-over: not flagged for normal turn-taking or a deliberate interruption", () => {
  const turns = [
    turn("u1", "user", 0, 5),
    turn("a1", "assistant", 6.5, 12),
    // the person interrupts 3 s into the agent's turn to answer early
    turn("a2", "assistant", 20, 30, true),
    turn("u2", "user", 23, 40),
    // a trailing sound barely past the agent's start
    turn("u3", "user", 41, 50.1),
    turn("a3", "assistant", 50, 55),
  ];
  assertEquals(talkOvers(turns), []);
});
