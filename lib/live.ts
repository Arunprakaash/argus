// A session counts as "in progress" only while the agent keeps reporting.
// Every ingest batch upserts the session row, so updated_at is a heartbeat.
// Must match the p_idle default in supabase/migrations/0016_live_status_and_stats.sql.
export const LIVE_IDLE_MS = 15 * 60 * 1000;

export function liveCutoffIso(now: number = Date.now()): string {
  return new Date(now - LIVE_IDLE_MS).toISOString();
}
