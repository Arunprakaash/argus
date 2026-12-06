import OpenAI from "openai";
import { db } from "./db";
import { env } from "./env";
import { getSemanticSearchSettings } from "./settings";
import type { WorkspaceId } from "./tenancy";

// One implementation of "find sessions by meaning", shared by the dashboard
// search box and the MCP tool.

export const SEMANTIC_SEARCH = {
  model: "text-embedding-3-small",
  maxQueryChars: 1000,
  defaultLimit: 8,
  threshold: 0.25,
} as const;

export type SemanticMatch = {
  id: string;
  room_name: string;
  status: string;
  completion_reason: string | null;
  candidate_name: string | null;
  agent_name: string | null;
  interview_type: string | null;
  started_at: string | null;
  ended_at: string | null;
  duration_sec: number | null;
  created_at: string;
  similarity: number;
};

export class SemanticSearchDisabledError extends Error {
  constructor() {
    super("Semantic search is turned off in Argus settings.");
  }
}

let client: OpenAI | null = null;
const openai = () => (client ??= new OpenAI({ apiKey: env.openaiApiKey() }));

export async function searchSessionsByMeaning(ws: WorkspaceId, query: string, limit: number = SEMANTIC_SEARCH.defaultLimit): Promise<SemanticMatch[]> {
  const q = query.trim();
  if (!q) return [];
  const { enabled } = await getSemanticSearchSettings(ws);
  if (!enabled) throw new SemanticSearchDisabledError();

  const resp = await openai().embeddings.create({ model: SEMANTIC_SEARCH.model, input: q.slice(0, SEMANTIC_SEARCH.maxQueryChars) });
  const { data, error } = await db().rpc("match_sessions", {
    p_workspace: ws,
    query_embedding: resp.data[0].embedding,
    match_count: limit,
    match_threshold: SEMANTIC_SEARCH.threshold,
  });
  if (error) throw new Error(`match_sessions: ${error.message}`);
  return (data ?? []) as SemanticMatch[];
}
