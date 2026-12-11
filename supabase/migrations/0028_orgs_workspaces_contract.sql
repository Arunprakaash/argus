-- 0028: organizations and workspaces, contract step.
--
-- Removes what the pre-workspace deploy relied on, now that ingest, the
-- webhook, the stats/search functions and the analyze Edge Function all work
-- per workspace. Also closes two holes that were waiting on this step:
--   * upsert_setting was SECURITY DEFINER and callable with the public anon
--     key, so anyone could rewrite deployment-wide settings;
--   * the global unique(room_name) let one workspace's room block another
--     workspace's ingest.

-- Sessions must name their workspace explicitly (ingest, webhook, API keys).
alter table public.sessions alter column workspace_id drop default;

-- Room names are unique per workspace only.
alter table public.sessions drop constraint if exists sessions_room_name_key;

-- Unscoped versions of the stats and search functions.
drop function if exists public.dashboard_stats(timestamptz, interval);
drop function if exists public.response_time_stats(timestamptz, text);
drop function if exists public.flag_counts(timestamptz);
drop function if exists public.match_sessions(vector, int, float);

-- Deployment-wide settings now live per workspace (copied in 0020).
drop function if exists public.upsert_setting(text, jsonb);
delete from public.settings
 where key in ('slack_integration', 'email_integration', 'generic_webhook_integration',
               'livekit_integration', 'semantic_search');

-- Roles live in org_members / workspace_members.
alter table public.profiles drop column if exists role;
