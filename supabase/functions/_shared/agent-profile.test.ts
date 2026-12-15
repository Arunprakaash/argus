// Agent profile presets, resolving and validation.
// Run: deno test supabase/functions/_shared/
import { assertEquals } from "jsr:@std/assert@1";
import { completionSucceeded, coveragePrompt, flagTypeFor, PRESETS, resolveAgentProfile, validateStoredProfile } from "./agent-profile.ts";

Deno.test("stored setting resolves to its preset; missing or unknown falls back to generic", () => {
  // Sections a profile no longer has (the old judge and review) are ignored.
  assertEquals(resolveAgentProfile({ version: 1, preset: "sia", overrides: { judge: null, review: { intro: "x" } } }), PRESETS.sia);
  assertEquals(resolveAgentProfile({ version: 1, preset: "sia" }), PRESETS.sia);
  assertEquals(resolveAgentProfile(null), PRESETS.generic);
  assertEquals(resolveAgentProfile({ preset: "nope" }), PRESETS.generic);
  const custom = resolveAgentProfile({ preset: "generic", overrides: { tools: { end_call: { label: "Call ended" } }, coverage: false } });
  assertEquals(custom.tools.end_call.label, "Call ended");
  assertEquals(custom.coverage, false);
});

Deno.test("Sia completion and flags behave as before", () => {
  const sia = PRESETS.sia;
  assertEquals(completionSucceeded(sia, "complete_interview", "Interview completed."), true);
  assertEquals(completionSucceeded(sia, "complete_interview", "Please revisit question 2"), false);
  assertEquals(completionSucceeded(PRESETS.generic, "complete_interview", "done"), false);
  assertEquals(flagTypeFor(sia, "handle_profanity"), "profanity");
  assertEquals(flagTypeFor(sia, "complete_interview"), undefined);
});

Deno.test("saving: unchanged preset stores no overrides; edits store only their section and resolve back", () => {
  const same = validateStoredProfile({ preset: "sia", profile: PRESETS.sia });
  assertEquals(same, { ok: true, stored: { version: 1, preset: "sia" } });

  const edited = { ...PRESETS.sia, tools: { end_call: { label: "Call ended", flag: "ended" } } };
  const r = validateStoredProfile({ preset: "sia", profile: edited });
  if (!r.ok) throw new Error(r.error);
  assertEquals(Object.keys(r.stored.overrides ?? {}), ["tools"]);
  assertEquals(resolveAgentProfile(r.stored), edited);
});

Deno.test("saving rejects bad input", () => {
  const bad = (profile: unknown) => validateStoredProfile({ preset: "generic", profile }).ok;
  assertEquals(validateStoredProfile({ preset: "nope", profile: PRESETS.generic }).ok, false);
  assertEquals(bad({ ...PRESETS.generic, completion: { tool: "done", failedPattern: "(" } }), false);
  assertEquals(bad({ ...PRESETS.generic, tools: { "bad name": { label: "x" } } }), false);
  assertEquals(bad({ ...PRESETS.generic, tools: { ok: { label: "x", flag: "Not Snake" } } }), false);
  assertEquals(bad({ ...PRESETS.generic, coverage: "yes" }), false);
  assertEquals(bad({ ...PRESETS.generic, testCallers: "Bot" }), false);
  assertEquals(bad({ ...PRESETS.generic, testCallers: ['Say "hi"'] }), false);
  assertEquals(bad({ ...PRESETS.generic, testCallers: ["  "] }), false);
});

Deno.test("test callers: Sia's check is one; a saved list is trimmed, de-duplicated and kept", () => {
  assertEquals(PRESETS.sia.testCallers, ["Synthetic Candidate"]);
  assertEquals(PRESETS.generic.testCallers, []);
  const r = validateStoredProfile({ preset: "generic", profile: { ...PRESETS.generic, testCallers: [" QA Bot ", "QA Bot", "Load test"] } });
  if (!r.ok) throw new Error(r.error);
  assertEquals(r.stored.overrides, { testCallers: ["QA Bot", "Load test"] });
  assertEquals(resolveAgentProfile(r.stored).testCallers, ["QA Bot", "Load test"]);
  // Profiles saved before test callers existed keep their preset's list.
  assertEquals(resolveAgentProfile({ version: 1, preset: "sia", overrides: { coverage: false } }).testCallers, ["Synthetic Candidate"]);
});

// The coverage prompt Argus used before profiles had words: Sia's must not change.
const SIA_COVERAGE_BEFORE = `You are verifying whether a specific interview question was asked during an interview.
Given all messages spoken by the interviewer and ONE target question, answer whether
the interviewer asked that question (or a clear paraphrase of it).

Rules:
- Paraphrasing, reordering words, or natural conversational rephrasing all count as asked.
- If the question was clearly raised at any point, return asked: true.
- Only return asked: false if the question topic was never raised at all.`;

Deno.test("Sia coverage prompt is unchanged; generic reads as a call", () => {
  const sia = coveragePrompt(PRESETS.sia, "Why this role?", "[1] Hi");
  assertEquals(sia.system, SIA_COVERAGE_BEFORE);
  assertEquals(sia.user, "Target question: Why this role?\n\nInterviewer messages:\n[1] Hi");
  const gen = coveragePrompt(PRESETS.generic, "Q", "[1] Hi");
  assertEquals(gen.system.startsWith("You are verifying whether a specific call question was asked during a call."), true);
  assertEquals(gen.user, "Target question: Q\n\nAgent messages:\n[1] Hi");
});

Deno.test("words are validated and lower-cased", () => {
  const ok = validateStoredProfile({ preset: "generic", profile: { ...PRESETS.generic, terms: { person: "Customer", conversation: "support call", agent: "agent" } } });
  if (!ok.ok) throw new Error(ok.error);
  assertEquals(resolveAgentProfile(ok.stored).terms.person, "customer");
  assertEquals(validateStoredProfile({ preset: "generic", profile: { ...PRESETS.generic, terms: { person: "", conversation: "call", agent: "agent" } } }).ok, false);
});
