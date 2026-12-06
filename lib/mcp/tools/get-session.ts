import * as z from "zod/v4";
import { defineTool, READ_ONLY } from "../define";
import { PERMISSIONS } from "../../permissions";
import { SessionId } from "../schemas";
import { loadSession, SessionSummary, toSessionSummary } from "../session";
import { fmtSec } from "../../response-time";
import { sessionResourceUri, transcriptResourceUri } from "../shape";

export default defineTool({
  name: "get_session",
  title: "Session summary",
  description:
    "Everything about one session except the transcript: outcome, analysis verdicts (coverage, issues, completion, quality), " +
    "flags with seconds from start, response-time summary, tool calls and QA notes. Start here when investigating a session.",
  permission: PERMISSIONS.sessionsRead,
  scope: "session",
  annotations: READ_ONLY,
  input: z.strictObject({ session_id: SessionId }),
  output: SessionSummary,
  async run({ session_id }, { ws }) {
    const detail = await loadSession(ws, session_id);
    const s = toSessionSummary(ws, detail);
    const rt = s.response_time;
    return {
      summary:
        `${s.candidate ?? `Unknown ${detail.profile.terms.person}`}: ${s.status}${s.completion_reason ? ` (${s.completion_reason})` : ""}${s.is_live ? ", live now" : ""}. ` +
        `${s.flags.length} flag${s.flags.length === 1 ? "" : "s"}; typical reply ${fmtSec(rt.median_sec)}, ${rt.slow} of ${rt.replies} slow.`,
      data: s,
      links: [
        { uri: sessionResourceUri(s.id), name: "Session summary", mimeType: "application/json" },
        { uri: transcriptResourceUri(s.id), name: "Transcript", mimeType: "text/markdown" },
      ],
    };
  },
});
