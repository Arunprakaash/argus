// Test case types and limits, safe to import from client components.
// Server-side reads and writes: lib/test-cases.ts.

/** Same limits as the table's checks. */
export const TEST_CASE_LIMITS = { name: 120, expected: 5000 } as const;

export const SNAPSHOT_VERSION = 1;

export type TestCaseTurn = { role: string; text: string; atSec: number; interrupted: boolean };

/** The call as it was when saved. */
export type TestCaseSnapshot = {
  version: typeof SNAPSHOT_VERSION;
  candidate: string | null;
  startedAt: string | null;
  durationSec: number | null;
  fixedQuestions: string[];
  turns: TestCaseTurn[];
};

export type TestCaseSummary = {
  id: string;
  name: string;
  expected: string;
  sessionId: string | null;
  candidate: string | null;
  createdBy: string | null;
  createdAt: string;
};

export type TestCase = TestCaseSummary & { snapshot: TestCaseSnapshot };
