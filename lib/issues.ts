// What can be wrong with a session, for the Sessions list's issue filter and
// column. Client-safe. The query side is in listSessions (lib/data.ts).
//
//   missed_questions  completed, but the coverage re-check found a fixed question never asked
//   closed_early      the agent tried to close with something unfinished (a rule-based flag)
//   talked_over       the agent spoke over the person (a rule-based flag)
//   other_flags       any other flag: the agent's flag tools, proctoring

import type { AgentProfile } from "./agent-profile";
import { SIGNAL_FLAGS } from "./signals";

export const ISSUES = [
  { key: "missed_questions", label: "Missed questions", short: "Missed", detail: "Completed, but a fixed question was never asked", needs: "coverage" },
  { key: SIGNAL_FLAGS.closedEarly, label: "Closed early", short: "Closed early", detail: "The agent tried to wrap up with something unfinished and was sent back", needs: "completion" },
  { key: SIGNAL_FLAGS.talkedOver, label: "Talked over", short: "Talked over", detail: "The agent started speaking with the person and was cut short", needs: null },
  { key: "other_flags", label: "Other flags", short: "Flags", detail: "Flags from the agent's tools or proctoring", needs: null },
] as const satisfies readonly { key: string; label: string; short: string; detail: string; needs: keyof AgentProfile | null }[];

export type Issue = (typeof ISSUES)[number];
export type IssueKey = Issue["key"];

/** The Sessions filter: one issue, or any of them. */
export const ANY_ISSUE = "any";
export type IssueFilter = IssueKey | typeof ANY_ISSUE;

export function parseIssueFilter(v: string | null | undefined): IssueFilter | undefined {
  return v === ANY_ISSUE || ISSUES.some((i) => i.key === v) ? (v as IssueFilter) : undefined;
}

/** The issues a workspace's agent can have. */
export function issuesFor(p: Pick<AgentProfile, "coverage" | "completion">): Issue[] {
  return ISSUES.filter((i) => !i.needs || !!p[i.needs]);
}

export type IssueCounts = Record<IssueKey, number>;

/** How many of each issue a session has: flags by type, and the missed questions once it completed. */
export function issueCounts(s: { status: string; flagTypes: string[]; missing: number }): IssueCounts {
  const signals: string[] = Object.values(SIGNAL_FLAGS);
  const count = (type: string) => s.flagTypes.filter((t) => t === type).length;
  return {
    missed_questions: s.status === "completed" ? s.missing : 0,
    [SIGNAL_FLAGS.closedEarly]: count(SIGNAL_FLAGS.closedEarly),
    [SIGNAL_FLAGS.talkedOver]: count(SIGNAL_FLAGS.talkedOver),
    other_flags: s.flagTypes.filter((t) => !signals.includes(t)).length,
  } as IssueCounts;
}
