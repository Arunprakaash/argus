import type { Tool } from "../define";
import searchSessions from "./search-sessions";
import searchByMeaning from "./search-by-meaning";
import getSession from "./get-session";
import getTranscript from "./get-transcript";
import getTimeline from "./get-timeline";
import getResponseTimeStats from "./get-response-time-stats";
import getOverview from "./get-overview";
import listFlags from "./list-flags";

export { searchSessions, searchByMeaning, getSession, getTranscript, getTimeline, getResponseTimeStats, getOverview, listFlags };

/** tools/list order (the spec asks for a deterministic order). */
export const TOOLS: Tool[] = [
  searchSessions,
  searchByMeaning,
  getSession,
  getTranscript,
  getTimeline,
  getResponseTimeStats,
  getOverview,
  listFlags,
];
