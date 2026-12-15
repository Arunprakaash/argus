// Agent profile: how Argus reads one workspace's agent. Which tool calls are
// flags, what marks an interview complete (and so when the agent tried to close
// too early), whether fixed questions are re-checked, the words for its calls,
// and which callers are tests.
//
// Shared by the Next.js app (lib/agent-profile.ts) and the analyze Edge Function,
// so it must stay dependency-free and valid in both Node and Deno.
//
// Stored per workspace in public.workspace_settings under AGENT_PROFILE_KEY as
// { version: 1, preset, overrides? }: the preset lives here, so a fix to a preset
// reaches every workspace that uses it. Each overridden section (tools, completion,
// coverage, terms, testCallers) replaces the preset's section whole; sections a profile no
// longer has (an old judge or review) are ignored.

export const AGENT_PROFILE_KEY = "agent_profile";

export type ToolRule = {
  /** How the call reads in the transcript and timeline. */
  label: string;
  /** Flag type written when the agent calls this tool. */
  flag?: string;
};

/** The words for this agent's calls, lower case: shown in the app and used in AI prompts. */
export type Terms = {
  /** Who the agent talks to: "candidate", "caller", "customer". */
  person: string;
  /** What one session is: "interview", "call". */
  conversation: string;
  /** How AI prompts refer to the agent: "interviewer", "agent". */
  agent: string;
};

export type AgentProfile = {
  tools: Record<string, ToolRule>;
  /** A tool call that marks the interview completed, unless its output matches
   *  `failedPattern` (case-insensitive regex): such a call sent the agent back, so
   *  it tried to close too early. null: LiveKit's close reason decides. */
  completion: { tool: string; failedPattern: string } | null;
  /** Re-check that each fixed question was asked. */
  coverage: boolean;
  terms: Terms;
  /** Names the person on a test call goes by (exact match). The Sessions list hides
   *  their sessions unless the viewer asks for them. */
  testCallers: string[];
};

const SIA: AgentProfile = {
  tools: {
    handle_out_of_context: { label: "Out of context", flag: "out_of_context" },
    handle_profanity: { label: "Profanity detected", flag: "profanity" },
    handle_prompt_injection: { label: "Prompt injection attempt", flag: "prompt_injection" },
    postpone_interview: { label: "Candidate tried to postpone", flag: "postpone_interview" },
    complete_interview: { label: "Interview completed" },
    give_candidate_time: { label: "Gave candidate time" },
  },
  // Sia's "go back" reply opens with "A quick review found items to finish before closing"; the
  // other wordings are from earlier versions of its completion check.
  completion: { tool: "complete_interview", failedPattern: "items to finish before closing|revisit|missing|not .*asked|haven't asked" },
  coverage: true,
  terms: { person: "candidate", conversation: "interview", agent: "interviewer" },
  // The scheduled check that calls Sia to make sure it's up.
  testCallers: ["Synthetic Candidate"],
};

const GENERIC: AgentProfile = {
  tools: {},
  completion: null,
  coverage: true,
  terms: { person: "caller", conversation: "call", agent: "agent" },
  testCallers: [],
};

export const PRESETS = { sia: SIA, generic: GENERIC } as const;
export type PresetId = keyof typeof PRESETS;
export const PRESET_NAMES: Record<PresetId, string> = { sia: "Sia (structured interview)", generic: "Generic voice agent" };
export const PRESET_SUMMARIES: Record<PresetId, string> = {
  sia: "Sia's tools, its completion check and question coverage.",
  generic: "No agent-specific tools; question coverage when a session has fixed questions.",
};
/** Workspaces with no saved profile. */
export const DEFAULT_PRESET: PresetId = "generic";

export type StoredAgentProfile = { version: 1; preset: PresetId; overrides?: Partial<AgentProfile> };

const SECTIONS = ["tools", "completion", "coverage", "terms", "testCallers"] as const satisfies readonly (keyof AgentProfile)[];

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isPreset = (v: unknown): v is PresetId => typeof v === "string" && v in PRESETS;

/** Which preset a stored setting builds on. */
export const storedPreset = (raw: unknown): PresetId => (isObject(raw) && isPreset(raw.preset) ? raw.preset : DEFAULT_PRESET);

/** The stored setting as a full profile: its preset with any overrides on top. Never throws. */
export function resolveAgentProfile(raw: unknown): AgentProfile {
  const stored = isObject(raw) ? raw : {};
  const base = PRESETS[storedPreset(raw)];
  const o = isObject(stored.overrides) ? (stored.overrides as Partial<AgentProfile>) : {};
  return {
    tools: isObject(o.tools) ? (o.tools as AgentProfile["tools"]) : base.tools,
    completion: o.completion === null || isObject(o.completion) ? (o.completion as AgentProfile["completion"]) : base.completion,
    coverage: typeof o.coverage === "boolean" ? o.coverage : base.coverage,
    terms: isObject(o.terms) ? (o.terms as AgentProfile["terms"]) : base.terms,
    testCallers: Array.isArray(o.testCallers) ? o.testCallers.filter((n): n is string => typeof n === "string") : base.testCallers,
  };
}

/** The setting to store for `profile` on top of `preset`: only the sections that differ. */
export function toStoredProfile(preset: PresetId, profile: AgentProfile): StoredAgentProfile {
  const base = PRESETS[preset];
  const overrides: Partial<AgentProfile> = {};
  for (const k of SECTIONS) {
    if (JSON.stringify(profile[k]) !== JSON.stringify(base[k])) (overrides as Record<string, unknown>)[k] = profile[k];
  }
  return Object.keys(overrides).length ? { version: 1, preset, overrides } : { version: 1, preset };
}

/** Limits on what a workspace admin can save, so a profile stays a few KB and every pattern compiles. */
export const PROFILE_LIMITS = { tools: 50, name: 64, label: 80, pattern: 200, term: 30, testCallers: 20, caller: 80 } as const;
const TERM = /^[a-z][a-z -]*$/;
const TOOL_NAME = /^[A-Za-z0-9_.:-]+$/;
const SNAKE = /^[a-z0-9_]{1,40}$/;
/** Quotes and backslashes would break the list filter the Sessions query builds from these names. */
const CALLER_NAME = /^[^"\\]+$/;

/** A full profile from untrusted input, or an error message naming the first problem. */
export function validateAgentProfile(raw: unknown): { ok: true; profile: AgentProfile } | { ok: false; error: string } {
  const L = PROFILE_LIMITS;
  const fail = (error: string) => ({ ok: false as const, error });
  if (!isObject(raw)) return fail("Profile must be an object.");
  const { tools, completion, coverage, terms, testCallers } = raw;

  if (!isObject(tools)) return fail("Tools must be an object.");
  const entries = Object.entries(tools);
  if (entries.length > L.tools) return fail(`At most ${L.tools} tools.`);
  const cleanTools: AgentProfile["tools"] = {};
  for (const [name, rule] of entries) {
    if (!TOOL_NAME.test(name) || name.length > L.name) return fail(`Tool name "${name}" may use letters, digits, _ . : - (up to ${L.name}).`);
    if (!isObject(rule) || typeof rule.label !== "string" || !rule.label.trim() || rule.label.length > L.label) {
      return fail(`Tool "${name}" needs a label of up to ${L.label} characters.`);
    }
    if (rule.flag !== undefined && (typeof rule.flag !== "string" || !SNAKE.test(rule.flag))) {
      return fail(`Tool "${name}": flag type must be lower_snake_case (up to 40).`);
    }
    cleanTools[name] = rule.flag ? { label: rule.label.trim(), flag: rule.flag } : { label: rule.label.trim() };
  }

  let cleanCompletion: AgentProfile["completion"] = null;
  if (completion !== null) {
    if (!isObject(completion) || typeof completion.tool !== "string" || !TOOL_NAME.test(completion.tool) || completion.tool.length > L.name) {
      return fail("Completion: pick a tool name.");
    }
    const pattern = completion.failedPattern;
    if (typeof pattern !== "string" || !pattern || pattern.length > L.pattern) {
      return fail(`Completion: the pattern must be 1–${L.pattern} characters.`);
    }
    try {
      new RegExp(pattern, "i");
    } catch {
      return fail("Completion: the pattern isn't a valid regular expression.");
    }
    cleanCompletion = { tool: completion.tool, failedPattern: pattern };
  }
  if (typeof coverage !== "boolean") return fail("Coverage must be on or off.");

  if (!isObject(terms)) return fail("Words must be an object.");
  const cleanTerms = {} as Terms;
  for (const k of ["person", "conversation", "agent"] as const) {
    const t = typeof terms[k] === "string" ? (terms[k] as string).trim().toLowerCase() : "";
    if (!TERM.test(t) || t.length > L.term) return fail(`Words: "${k}" must be 1–${L.term} letters (spaces and hyphens allowed).`);
    cleanTerms[k] = t;
  }

  if (!Array.isArray(testCallers)) return fail("Test callers must be a list.");
  if (testCallers.length > L.testCallers) return fail(`At most ${L.testCallers} test callers.`);
  const cleanCallers: string[] = [];
  for (const n of testCallers) {
    const name = typeof n === "string" ? n.trim() : "";
    if (!name || name.length > L.caller || !CALLER_NAME.test(name)) {
      return fail(`Test caller "${String(n)}": 1–${L.caller} characters, without quotes or backslashes.`);
    }
    if (!cleanCallers.includes(name)) cleanCallers.push(name);
  }

  return {
    ok: true,
    profile: {
      tools: cleanTools,
      completion: cleanCompletion,
      coverage,
      terms: cleanTerms,
      testCallers: cleanCallers,
    },
  };
}

/** A stored setting from untrusted input: its preset plus the validated profile, as overrides. */
export function validateStoredProfile(raw: unknown): { ok: true; stored: StoredAgentProfile } | { ok: false; error: string } {
  if (!isObject(raw) || !isPreset(raw.preset)) return { ok: false, error: "Pick a preset." };
  const v = validateAgentProfile(raw.profile);
  return v.ok ? { ok: true, stored: toStoredProfile(raw.preset, v.profile) } : v;
}

const matches = (pattern: string, output: unknown) => new RegExp(pattern, "i").test(JSON.stringify(output ?? ""));

/** Display name for a tool call; unknown tools show their own name. */
export const toolLabel = (p: AgentProfile, name: string) => p.tools[name]?.label ?? name;

/** The flag type a tool call raises, if any. */
export const flagTypeFor = (p: AgentProfile, name: string): string | undefined => p.tools[name]?.flag;

/** Whether this call is the completion tool. */
export const isCompletionCall = (p: AgentProfile, name: string) => p.completion?.tool === name;

/** Whether this completion-tool call means the interview finished (its output isn't a "go back" reply). */
export function completionSucceeded(p: AgentProfile, name: string, output: unknown): boolean {
  return !!p.completion && p.completion.tool === name && !matches(p.completion.failedPattern, output);
}

/** "candidate" → "Candidate", for labels. */
export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const article = (s: string) => (/^[aeiou]/i.test(s) ? `an ${s}` : `a ${s}`);

/** The coverage re-check request for one fixed question, in the profile's words.
 *  `agentMessages` is everything the agent said, numbered. */
export function coveragePrompt(p: AgentProfile, question: string, agentMessages: string): { system: string; user: string } {
  const { conversation, agent } = p.terms;
  const system = `You are verifying whether a specific ${conversation} question was asked during ${article(conversation)}.
Given all messages spoken by the ${agent} and ONE target question, answer whether
the ${agent} asked that question (or a clear paraphrase of it).

Rules:
- Paraphrasing, reordering words, or natural conversational rephrasing all count as asked.
- If the question was clearly raised at any point, return asked: true.
- Only return asked: false if the question topic was never raised at all.`;
  return { system, user: `Target question: ${question}\n\n${cap(agent)} messages:\n${agentMessages}` };
}
