-- Indexes from the December audit.
--
-- analyses (workspace_id, created_at): the Functions page reads a workspace's
--   runs by time (latest run, 90-day history, last error per check). Only
--   analyses_session_idx existed, so each read scanned every workspace's rows.
-- analyses (workspace_id, kind, created_at) where status = 'error': the last
--   error per check, without reading the successful runs.
-- mcp_calls (session_id): deleting a session (purge, retention) cascades to
--   mcp_calls through this foreign key, which had no index.
--
-- note_mentions (annotation_id) already has one through its
-- unique (annotation_id, user_id) constraint.
--
-- On prod, build each index with CREATE INDEX CONCURRENTLY, one statement per
-- request, so writes aren't blocked while it builds.

create index if not exists analyses_workspace_time_idx
  on public.analyses (workspace_id, created_at desc);

create index if not exists analyses_workspace_errors_idx
  on public.analyses (workspace_id, kind, created_at desc)
  where status = 'error';

create index if not exists mcp_calls_session_idx
  on public.mcp_calls (session_id)
  where session_id is not null;
