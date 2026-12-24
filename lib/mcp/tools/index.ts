import type { Tool } from "../define";
import searchSessions from "./search-sessions";
import searchByMeaning from "./search-by-meaning";
import getSession from "./get-session";
import getSessionMedia from "./get-session-media";
import getTranscript from "./get-transcript";
import getTimeline from "./get-timeline";
import getResponseTimeStats from "./get-response-time-stats";
import getOverview from "./get-overview";
import listFlags from "./list-flags";
import listWorkspaces from "./list-workspaces";
import listTestCases from "./list-test-cases";
import getTestCase from "./get-test-case";
import addNote from "./add-note";

export { listWorkspaces, searchSessions, searchByMeaning, getSession, getSessionMedia, getTranscript, getTimeline, getResponseTimeStats, getOverview, listFlags, listTestCases, getTestCase, addNote };

/** tools/list order (the spec asks for a deterministic order). */
export const TOOLS: Tool[] = [
  listWorkspaces,
  searchSessions,
  searchByMeaning,
  getSession,
  getSessionMedia,
  getTranscript,
  getTimeline,
  getResponseTimeStats,
  getOverview,
  listFlags,
  listTestCases,
  getTestCase,
  addNote,
];

/** The tools an AI app can call by name, for the MCP settings page. */
export const MODEL_TOOLS = TOOLS.filter((t) => !t.appOnly);
