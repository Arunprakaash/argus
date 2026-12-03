-- 0016: accurate "in progress" + dashboard aggregates computed in Postgres.
--
-- Why: a session only leaves `active` when the agent's final `close` event (or a
-- successful complete_interview) reaches /api/ingest/events. If the agent crashes,
-- the observer drops its last batch, or the LiveKit webhook is missed (LiveKit
-- documents webhook delivery as best-effort), the row stays `active` forever and
-- the dashboard keeps saying "N sessions in progress".
--
-- While an interview runs, every ingest batch upserts the session row, so
-- `updated_at` works as a heartbeat. "Live" = status active, no ended_at, and a
-- heartbeat within the idle window. Anything else is closed as abandoned.

create index if not exists sessions_active_heartbeat_idx
  on public.sessions (updated_at) where status = 'active';

create or replace function public.close_stale_sessions(
  p_idle interval default interval '15 minutes'
)
returns integer
language sql
security definer
set search_path = public
as $$
  with closed as (
    update public.sessions
       set status            = 'abandoned',
           completion_reason = coalesce(completion_reason,
                                 case when ended_at is not null then 'room_finished'
                                      else 'stale_no_activity' end),
           ended_at          = coalesce(ended_at, updated_at)
     where status = 'active'
       and (
         -- room closed (webhook) but the agent never reported a close; small
         -- grace period so a late final batch can still mark it completed
         (ended_at is not null and ended_at < now() - interval '2 minutes')
         -- no heartbeat for the idle window
         or updated_at < now() - p_idle
       )
    returning 1
  )
  select count(*)::int from closed;
$$;

revoke execute on function public.close_stale_sessions(interval) from public, anon, authenticated;
grant execute on function public.close_stale_sessions(interval) to service_role;

-- Sweep every 5 minutes (pure SQL, no Edge Function invocation). Scheduling an
-- existing job name replaces it, so this is safe to re-run.
select cron.schedule(
  'close-stale-sessions',
  '*/5 * * * *',
  $$ select public.close_stale_sessions(); $$
);

-- One-off cleanup of rows that are already stuck.
select public.close_stale_sessions();


-- Dashboard strip aggregates. Previously the app downloaded every session's
-- `metrics` JSON plus every issue analysis on each page load (and again on every
-- realtime refresh) and summed them in Node. This returns a few hundred bytes.
create or replace function public.dashboard_stats(
  p_from timestamptz default null,
  p_idle interval   default interval '15 minutes'
)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with s as (
    select id, status, duration_sec, metrics
      from public.sessions
     where p_from is null or created_at >= p_from
  ),
  usage as (
    select u->>'type'  as type,
           u->>'model' as model,
           sum(coalesce((u->>'input_tokens')::numeric, 0))     as input_tokens,
           sum(coalesce((u->>'output_tokens')::numeric, 0))    as output_tokens,
           sum(coalesce((u->>'characters_count')::numeric, 0)) as characters,
           sum(coalesce((u->>'audio_duration')::numeric, 0))   as audio_sec
      from s
      cross join lateral jsonb_array_elements(
        case when jsonb_typeof(s.metrics->'model_usage') = 'array'
             then s.metrics->'model_usage' else '[]'::jsonb end
      ) as u
     group by 1, 2
  )
  select jsonb_build_object(
    'total',            (select count(*) from s),
    'completed',        (select count(*) from s where status = 'completed'),
    'abandoned',        (select count(*) from s where status = 'abandoned'),
    'avg_duration_sec', (select avg(duration_sec) from s where duration_sec is not null),
    'with_issues',      (select count(*)
                           from public.analyses a
                           join s on s.id = a.session_id
                          where a.kind = 'issue_detection'
                            and jsonb_typeof(a.verdict->'findings') = 'array'
                            and jsonb_array_length(a.verdict->'findings') > 0),
    -- live right now, independent of the period filter
    'active',           (select count(*)
                           from public.sessions
                          where status = 'active'
                            and ended_at is null
                            and updated_at >= now() - p_idle),
    'usage',            coalesce((select jsonb_agg(to_jsonb(usage)) from usage), '[]'::jsonb)
  );
$$;

revoke execute on function public.dashboard_stats(timestamptz, interval) from public, anon, authenticated;
grant execute on function public.dashboard_stats(timestamptz, interval) to service_role;
