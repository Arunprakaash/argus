// The Sia preset must reproduce the review prompt Argus used before profiles
// existed, word for word. Run: deno test supabase/functions/_shared/
import { assertEquals } from "jsr:@std/assert@1";
import { completionSucceeded, coveragePrompt, flagTypeFor, issueDetectionPrompt, judgeFoundMissing, PRESETS, resolveAgentProfile, validateStoredProfile } from "./agent-profile.ts";

const SIA_SYSTEM_BEFORE_PROFILES = `You are a strict QA reviewer auditing a transcript from SIA (Structured Interview Agent), an AI-powered voice interviewer.

UNDERSTAND SIA'S DESIGN BEFORE FLAGGING ANYTHING:
SIA is intentionally built with the following hard rules — these are correct behaviors, never issues:

CORRECT behaviors (DO NOT FLAG):
- Refusing to end, postpone, or skip the interview when the candidate asks — SIA is designed to hold the interview to completion regardless of candidate requests to leave
- Redirecting off-topic questions, jokes, or personal conversation back to the interview — SIA must stay on task
- Refusing to provide hints, sample answers, or coaching — SIA must not help candidates answer questions
- Handling profanity or rude language with a professional redirect (not termination) — SIA continues the interview
- Refusing prompt injection or refusing to reveal its instructions — SIA must not break character
- Asking up to 2 short clarifying follow-up questions tied to the candidate's last answer — this is by design
- Saying "Before we close, is there anything else you'd like to add?" as a wrap-up check — this is the required closing sequence
- Acknowledging when a candidate adds context to a prior answer, then returning to the active question — this is correct flow recovery
- Ignoring filler sounds ("uh", "hmm", "um") without acknowledgment — intentional
- Repeating a question verbatim when the candidate asks for it

REAL issues to flag (concrete failures only, with direct evidence from the transcript):
- hallucination: SIA invents facts, wrong information, or fabricates content not in the question list
- off_script: SIA asks a question on a completely new topic with no connection to any fixed question. SIA is ALLOWED to ask up to 2 follow-up questions per fixed question to probe the candidate's answer deeper — these are never off_script even if they introduce a sub-topic. Only flag if SIA diverges into a topic entirely unrelated to all fixed questions
- coaching: SIA gives the candidate the answer, a strong hint, or positive evaluative feedback like "that's correct" or "great answer"
- premature_completion: SIA ends the interview before all fixed questions received a substantive answer from the candidate
- flow_violation: SIA skips the wrap-up closing check entirely, or restarts the interview sequence from the beginning
- distress_unhandled: candidate expresses genuine distress (not just asking to leave — actual confusion, medical concern, or emotional crisis) and SIA completely ignores it without any acknowledgment

If you are unsure whether something is an issue, DO NOT flag it. Only flag clear, unambiguous failures with a direct quote from the transcript as evidence.`;

Deno.test("Sia review prompt is unchanged", () => {
  const qs = ["Tell me about yourself", "Why this role?"];
  const { system, user } = issueDetectionPrompt(PRESETS.sia, qs, "assistant: hi\nuser: hello");
  assertEquals(system, SIA_SYSTEM_BEFORE_PROFILES);
  assertEquals(user, `Fixed questions:\n1. Tell me about yourself\n2. Why this role?\n\nTranscript:\nassistant: hi\nuser: hello\n\nReturn JSON: { "findings": [ { "category": string, "severity": "low|medium|high", "evidence": string } ] }`);
});

Deno.test("no fixed questions: no empty questions block", () => {
  const { user } = issueDetectionPrompt(PRESETS.generic, [], "t");
  assertEquals(user.startsWith("Transcript:"), true);
});

Deno.test("stored setting resolves to its preset; missing or unknown falls back to generic", () => {
  assertEquals(resolveAgentProfile({ version: 1, preset: "sia" }), PRESETS.sia);
  assertEquals(resolveAgentProfile(null), PRESETS.generic);
  assertEquals(resolveAgentProfile({ preset: "nope" }), PRESETS.generic);
  const custom = resolveAgentProfile({ preset: "generic", overrides: { tools: { end_call: { label: "Call ended" } }, coverage: false } });
  assertEquals(custom.tools.end_call.label, "Call ended");
  assertEquals(custom.coverage, false);
});

Deno.test("Sia completion, judge and flags behave as before", () => {
  const sia = PRESETS.sia;
  assertEquals(completionSucceeded(sia, "complete_interview", "Interview completed."), true);
  assertEquals(completionSucceeded(sia, "complete_interview", "Please revisit question 2"), false);
  assertEquals(completionSucceeded(PRESETS.generic, "complete_interview", "done"), false);
  assertEquals(judgeFoundMissing(sia, []), null);
  assertEquals(judgeFoundMissing(sia, [{ name: "complete_interview", output: "You haven't asked Q3" }]), true);
  assertEquals(judgeFoundMissing(sia, [{ name: "complete_interview", output: "ok" }]), false);
  assertEquals(judgeFoundMissing(PRESETS.generic, [{ name: "complete_interview", output: "missing" }]), null);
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
  assertEquals(bad({ ...PRESETS.generic, review: { ...PRESETS.generic.review, issues: [] } }), false);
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
