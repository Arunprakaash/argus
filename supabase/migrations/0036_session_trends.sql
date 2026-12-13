-- Session outcomes over time, for the Analytics trends.
--
-- One point per day (or per week once the window is longer than p_max_days),
-- every bucket in the window present, empty ones with zeros, so a chart's gaps
-- are real. Sessions fall in the bucket of their created_at in p_tz, the same
-- window column as dashboard_stats. Each point carries counts with their own
-- denominators (a rate is computed by the caller only where its denominator is
-- non-zero) and the model usage, which the app prices like dashboard_stats.
--
--   missed / coverage_checked       completed sessions with a fixed question never asked
--   closed_early, talked_over / analysed   sessions with that rule-based flag
--   flagged, flags                  the other flags (tools, proctoring)

create or replace function public.session_trends(
  p_workspace uuid,
  p_from      timestamptz default null,
  p_to        timestamptz default null,
  p_tz        text        default 'UTC',
  p_max_days  int         default 92
)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with s as (
    select id, status, duration_sec, metrics, (created_at at time zone p_tz) as local_at
      from public.sessions
     where workspace_id = p_workspace
       and (p_from is null or created_at >= p_from)
       and (p_to   is null or created_at <= p_to)
  ),
  span as (
    select coalesce((p_from at time zone p_tz), min(local_at)) as lo,
           coalesce((p_to   at time zone p_tz), max(local_at), (now() at time zone p_tz)) as hi
      from s
  ),
  unit as (
    select case when lo is not null and hi - lo > make_interval(days => p_max_days) then 'week' else 'day' end as u, lo, hi
      from span
  ),
  buckets as (
    select g::date as d
      from unit, generate_series(date_trunc(unit.u, unit.lo), date_trunc(unit.u, unit.hi), ('1 ' || unit.u)::interval) as g
     where unit.lo is not null
  ),
  per_session as (
    select date_trunc((select u from unit), s.local_at)::date as d,
           s.id, s.status, s.duration_sec, s.metrics,
           c.verdict as completion,
           r.verdict as coverage,
           f.closed_early, f.talked_over, f.other_flags
      from s
      left join public.analyses c on c.session_id = s.id and c.kind = 'completion'       and c.status = 'done'
      left join public.analyses r on r.session_id = s.id and r.kind = 'coverage_recheck' and r.status = 'done'
      -- the rule-based flags (raised by analyze, see _shared/signals.ts) apart from the rest
      cross join lateral (
        select count(*) filter (where type = 'closed_early') as closed_early,
               count(*) filter (where type = 'talked_over')  as talked_over,
               count(*) filter (where type not in ('closed_early', 'talked_over')) as other_flags
          from public.flags where session_id = s.id
      ) f
  ),
  counts as (
    select d,
           count(*)                                                                    as sessions,
           count(*) filter (where status = 'completed')                                as completed,
           count(*) filter (where status = 'abandoned')                                as abandoned,
           count(*) filter (where status in ('completed', 'abandoned'))                as ended,
           count(*) filter (where completion->'cleanlyCompleted' = 'true'::jsonb)        as clean,
           -- analysed: the completion verdict and the rule-based flags are saved by the same run
           count(*) filter (where completion is not null)                              as analysed,
           count(*) filter (where status = 'completed'
                              and jsonb_typeof(coverage->'missing') = 'array'
                              and jsonb_array_length(coverage->'missing') > 0)         as missed,
           count(*) filter (where status = 'completed' and coverage is not null)       as coverage_checked,
           count(*) filter (where completion is not null and closed_early > 0)         as closed_early,
           count(*) filter (where completion is not null and talked_over > 0)          as talked_over,
           count(*) filter (where other_flags > 0)                                     as flagged,
           coalesce(sum(other_flags), 0)                                               as flags,
           avg(duration_sec)                                                           as avg_duration_sec
      from per_session
     group by d
  ),
  usage as (
    select d, jsonb_agg(jsonb_build_object(
             'type', type, 'model', model,
             'input_tokens', input_tokens, 'cached_tokens', cached_tokens, 'output_tokens', output_tokens,
             'characters', characters, 'audio_sec', audio_sec)) as usage
      from (
        select p.d,
               u->>'type'  as type,
               u->>'model' as model,
               sum(coalesce((u->>'input_tokens')::numeric, 0))        as input_tokens,
               sum(coalesce((u->>'input_cached_tokens')::numeric, 0)) as cached_tokens,
               sum(coalesce((u->>'output_tokens')::numeric, 0))       as output_tokens,
               sum(coalesce((u->>'characters_count')::numeric, 0))    as characters,
               sum(coalesce((u->>'audio_duration')::numeric, 0))      as audio_sec
          from per_session p
          cross join lateral jsonb_array_elements(
            case when jsonb_typeof(p.metrics->'model_usage') = 'array' then p.metrics->'model_usage' else '[]'::jsonb end
          ) as u
         group by 1, 2, 3
      ) x
     group by d
  )
  select jsonb_build_object(
    'bucket', (select u from unit),
    'points', coalesce((
      select jsonb_agg(jsonb_build_object(
               'd',                  b.d,
               'sessions',           coalesce(c.sessions, 0),
               'completed',          coalesce(c.completed, 0),
               'abandoned',          coalesce(c.abandoned, 0),
               'ended',              coalesce(c.ended, 0),
               'clean',              coalesce(c.clean, 0),
               'analysed',           coalesce(c.analysed, 0),
               'missed',             coalesce(c.missed, 0),
               'coverage_checked',   coalesce(c.coverage_checked, 0),
               'closed_early',       coalesce(c.closed_early, 0),
               'talked_over',        coalesce(c.talked_over, 0),
               'flagged',            coalesce(c.flagged, 0),
               'flags',              coalesce(c.flags, 0),
               'avg_duration_sec',   c.avg_duration_sec,
               'usage',              coalesce(us.usage, '[]'::jsonb)
             ) order by b.d)
        from buckets b
        left join counts c  on c.d  = b.d
        left join usage  us on us.d = b.d
    ), '[]'::jsonb)
  );
$$;

revoke execute on function public.session_trends(uuid, timestamptz, timestamptz, text, int) from public, anon, authenticated;
grant execute on function public.session_trends(uuid, timestamptz, timestamptz, text, int) to service_role;
