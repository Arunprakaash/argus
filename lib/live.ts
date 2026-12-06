// A session counts as "in progress" only while the agent keeps reporting.
// Every ingest batch upserts the session row, so updated_at is a heartbeat.
// Must match the p_idle default in supabase/migrations/0016_live_status_and_stats.sql.
export const LIVE_IDLE_MS = 15 * 60 * 1000;

export function liveCutoffIso(now: number = Date.now()): string {
  return new Date(now - LIVE_IDLE_MS).toISOString();
}

/** Same rule as the dashboard's "in progress" filter, for one loaded session. */
export function isLiveSession(
  s: { status?: string | null; ended_at?: string | null; updated_at?: string | null },
  now: number = Date.now(),
): boolean {
  return s.status === "active" && !s.ended_at && !!s.updated_at && new Date(s.updated_at).getTime() >= now - LIVE_IDLE_MS;
}
