import * as z from "zod/v4";
import { listTestCases } from "../../test-cases";
import { PERMISSIONS } from "../../permissions";
import { mcpConfig, sessionUrl, testCaseUrl } from "../config";
import { defineTool, READ_ONLY } from "../define";
import { Cursor, cursor, limitSchema, NextCursor } from "../schemas";
import { candidateName, clip } from "../shape";

const page = mcpConfig.page.testCases;

export default defineTool({
  name: "list_test_cases",
  title: "Test cases",
  description:
    "Calls the team saved as test cases, newest first: each with what the agent should have done. " +
    "Open one with get_test_case for its saved transcript, e.g. to check a prompt change against it.",
  permission: PERMISSIONS.sessionsRead,
  scope: "workspace",
  annotations: READ_ONLY,
  input: z.strictObject({
    limit: limitSchema(page),
    cursor: Cursor.optional(),
  }),
  output: z.object({
    total: z.number().int(),
    test_cases: z.array(
      z.object({
        id: z.string(),
        name: z.string(),
        expected: z.string().describe("What the agent should do (clipped; full text in get_test_case)"),
        candidate: z.string().nullable(),
        saved_at: z.string(),
        session_url: z.string().nullable().describe("The original session, until retention deletes it"),
        url: z.string(),
      }),
    ),
    next_cursor: NextCursor,
  }),
  async run({ limit, cursor: after }, { ws }) {
    const offset = cursor.decode(after);
    const all = await listTestCases(ws.id);
    const items = all.slice(offset, offset + limit);
    return {
      summary: all.length ? `${all.length} test case${all.length === 1 ? "" : "s"}.` : "No test cases saved in this workspace.",
      data: {
        total: all.length,
        test_cases: items.map((c) => ({
          id: c.id,
          name: c.name,
          expected: clip(c.expected),
          candidate: candidateName(c.candidate),
          saved_at: c.createdAt,
          session_url: c.sessionId ? sessionUrl(ws.ref, c.sessionId) : null,
          url: testCaseUrl(ws.ref, c.id),
        })),
        next_cursor: cursor.next(offset, limit, all.length),
      },
    };
  },
});
