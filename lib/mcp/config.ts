import { withMoment } from "../moments";
import { testCasesPath } from "../slug";
import { env, intEnv } from "../env";
import pkg from "../../package.json";
import type { Period } from "../tz";

// Every tunable the MCP server uses lives here; nothing else hardcodes them.

export const MCP_PATH = "/api/mcp";

export const mcpConfig = {
  name: "argus",
  title: "Argus",
  version: pkg.version,

  /** Canonical resource URI (RFC 8707): what tokens must be issued for. */
  serverUrl: () => new URL(MCP_PATH, env.appUrl()),
  appUrl: () => env.appUrl(),

  /** Supabase Auth is the OAuth 2.1 authorization server. */
  issuer: () => `${env.supabaseUrl()}/auth/v1`,
  jwksUrl: () => new URL(`${env.supabaseUrl()}/auth/v1/.well-known/jwks.json`),
  authServerMetadataUrl: () => `${env.supabaseUrl()}/.well-known/oauth-authorization-server/auth/v1`,

  /** API keys are verified on every request, so they carry a short validity window. */
  apiKeyValiditySec: intEnv("MCP_API_KEY_VALIDITY_SEC", 300),

  rateLimitPerMinute: intEnv("MCP_RATE_LIMIT_PER_MIN", 120),

  page: {
    sessions: { default: intEnv("MCP_SESSIONS_PAGE", 20), max: 50 },
    meaning: { default: 8, max: 20 },
    transcript: { default: intEnv("MCP_TRANSCRIPT_PAGE", 80), max: 200 },
    flags: { default: intEnv("MCP_FLAGS_PAGE", 30), max: 100 },
    testCases: { default: intEnv("MCP_TEST_CASES_PAGE", 20), max: 100 },
  },

  /** Default windows when the caller doesn't pass a period. */
  defaultPeriod: { sessions: "30d", stats: "7d", flags: "7d" } satisfies Record<string, Period>,

  /** Clip long free text (agent/candidate lines, tool args) in summaries. */
  snippetChars: intEnv("MCP_SNIPPET_CHARS", 200),

  /** Window for the per-app activity shown on the MCP page. */
  activityDays: intEnv("MCP_ACTIVITY_DAYS", 30),
  /** Recent calls listed under each connected app. */
  activityShown: intEnv("MCP_ACTIVITY_SHOWN", 20),

  cache: {
    listsMs: intEnv("MCP_LIST_TTL_MS", 3_600_000),
    resourceMs: intEnv("MCP_RESOURCE_TTL_MS", 60_000),
  },
} as const;

/**
 * Dashboard link to a session; `wsRef` is "org/workspace". `tab` opens a tab;
 * `at` (seconds from the call's start) opens the replay at that moment.
 */
export function sessionUrl(wsRef: string, id: string, opts: { tab?: string; at?: number | null } = {}): string {
  const path = `${env.appUrl()}/${wsRef}/sessions/${id}`;
  const withTab = opts.tab ? `${path}?tab=${encodeURIComponent(opts.tab)}` : path;
  return opts.at != null ? withMoment(withTab, opts.at) : withTab;
}

/** Dashboard link to a test case; `wsRef` is "org/workspace". */
export const testCaseUrl = (wsRef: string, id: string) => `${env.appUrl()}${testCasesPath(`/${wsRef}`, id)}`;
