-- 0022: speed.
--
-- response_time_stats (sessions page, analytics, MCP) re-scanned every
-- conversation item in the database once per session: ~0.7 s on prod, up to
-- 5 s under load. A partial index on the rows it reads lets it go straight to
-- the workspace's items (~0.1 s).
--
-- Statistics: workspace_id was added to existing tables in 0020 and the
-- planner still guessed a workspace had ~3 sessions, so it picked
-- nested-loop plans (dashboard_stats: 59 ms → 9 ms after analyze).
--
-- On prod, build the index with CREATE INDEX CONCURRENTLY (outside a
-- transaction) so ingestion isn't blocked while it builds.

create index if not exists events_items_ws_idx
  on public.events (workspace_id, session_id)
  where type = 'conversation_item_added';

analyze public.sessions, public.events, public.analyses, public.flags,
        public.transcript_turns, public.annotations, public.recordings;
