import * as z from "zod/v4";
import { searchSessionsByMeaning, SemanticSearchDisabledError } from "../../semantic-search";
import { mcpConfig, sessionUrl } from "../config";
import { defineTool, READ_ONLY } from "../define";
import { ToolError } from "../errors";
import { PERMISSIONS } from "../../permissions";
import { limitSchema } from "../schemas";
import { candidateName, round } from "../shape";

export default defineTool({
  name: "search_by_meaning",
  title: "Search transcripts by meaning",
  description:
    "Find sessions whose conversation is about something, even when the words differ " +
    "(e.g. 'candidate asked about salary', 'agent repeated a question'). Ranks whole sessions by similarity; " +
    "open one with get_transcript to find the moment.",
  permission: PERMISSIONS.transcriptsRead,
  scope: "workspace",
  annotations: READ_ONLY,
  input: z.strictObject({
    query: z.string().trim().min(3).max(300).describe("What the conversation is about, in plain words"),
    limit: limitSchema(mcpConfig.page.meaning),
  }),
  output: z.object({
    sessions: z.array(
      z.object({
        id: z.string(),
        candidate: z.string().nullable(),
        status: z.string(),
        started_at: z.string().nullable(),
        similarity: z.number().describe("0–1; higher is closer"),
        url: z.string(),
      }),
    ),
  }),
  async run({ query, limit }, { ws }) {
    try {
      const hits = await searchSessionsByMeaning(ws.id, query, limit);
      return {
        summary: hits.length ? `${hits.length} sessions talk about this, closest first.` : "No session is close to that. Try other words.",
        data: {
          sessions: hits.map((h) => ({
            id: h.id,
            candidate: candidateName(h.candidate_name),
            status: h.status,
            started_at: h.started_at,
            similarity: round(h.similarity, 3) ?? 0,
            url: sessionUrl(ws.ref, h.id),
          })),
        },
      };
    } catch (e) {
      if (e instanceof SemanticSearchDisabledError) throw new ToolError(`${e.message} Use search_sessions instead.`);
      throw e;
    }
  },
});
