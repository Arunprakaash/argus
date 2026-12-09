-- 0027: custom date ranges.
--
-- The dashboard, analytics and MCP date filters can now pick any range, so the
-- stats functions take an upper bound (p_to, inclusive) next to p_from. Bodies
-- are unchanged otherwise. Adding a parameter changes the signature, so the old
-- versions are dropped first; callers pass named arguments and p_to defaults
-- to null, so code still calling without it keeps working.

drop function if exists public.dashboard_stats(uuid, timestamptz, interval);
drop function if exists public.response_time_stats(uuid, timestamptz, text);
drop function if exists public.flag_counts(uuid, timestamptz);

create function public.dashboard_stats(
  p_workspace uuid,
  p_from timestamptz default null,
  p_to   timestamptz default null,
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
     where workspace_id = p_workspace
       and (p_from is null or created_at >= p_from)
       and (p_to   is null or created_at <= p_to)
  ),
  usage as (
    select u->>'type'  as type,
           u->>'model' as model,
           sum(coalesce((u->>'input_tokens')::numeric, 0))        as input_tokens,
           sum(coalesce((u->>'input_cached_tokens')::numeric, 0)) as cached_tokens,
           sum(coalesce((u->>'output_tokens')::numeric, 0))       as output_tokens,
           sum(coalesce((u->>'characters_count')::numeric, 0))    as characters,
           sum(coalesce((u->>'audio_duration')::numeric, 0))      as audio_sec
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
                          where workspace_id = p_workspace
                            and status = 'active'
                            and ended_at is null
                            and updated_at >= now() - p_idle),
    'usage',            coalesce((select jsonb_agg(to_jsonb(usage)) from usage), '[]'::jsonb)
  );
$$;
revoke execute on function public.dashboard_stats(uuid, timestamptz, timestamptz, interval) from public, anon, authenticated;
grant execute on function public.dashboard_stats(uuid, timestamptz, timestamptz, interval) to service_role;

create function public.response_time_stats(
  p_workspace uuid,
  p_from timestamptz default null,
  p_to   timestamptz default null,
  p_tz   text        default 'UTC'
)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with items as (
    select e.session_id,
           e.payload->'item'->>'role'    as role,
           e.payload->'item'->'metrics'  as m,
           coalesce((e.payload->'item'->>'created_at')::float8, extract(epoch from e.ts)) as t
      from public.events e
      join public.sessions s on s.id = e.session_id
     where s.workspace_id = p_workspace
       and e.workspace_id = p_workspace
       and e.type = 'conversation_item_added'
       and e.payload->'item'->>'role' in ('user', 'assistant')
       and (p_from is null or s.created_at >= p_from)
       and (p_to   is null or s.created_at <= p_to)
  ),
  grouped as (
    -- each assistant item belongs to the most recent user item before it
    select *, count(*) filter (where role = 'user')
                over (partition by session_id order by t rows between unbounded preceding and current row) as grp
      from items
  ),
  carried as (
    -- carry the user's endpointing wait onto the assistant items that follow it
    select *, max((m->>'end_of_turn_delay')::float8) filter (where role = 'user')
                over (partition by session_id, grp) as user_eot
      from grouped
  ),
  replies as (
    select session_id,
           t,
           (m->>'e2e_latency')::float8                    as e2e,
           coalesce(user_eot, 0)                          as eot,
           coalesce((m->>'llm_node_ttft')::float8, 0)     as llm,
           coalesce((m->>'tts_node_ttfb')::float8, 0)     as tts
      from carried
     where role = 'assistant'
       and m ? 'e2e_latency'
  ),
  r as (
    select *, greatest(e2e - eot - llm - tts, 0) as other from replies
  ),
  q as (
    select count(*)                                                  as n,
           count(distinct session_id)                                as sessions,
           percentile_cont(0.5)  within group (order by e2e)         as p50,
           percentile_cont(0.9)  within group (order by e2e)         as p90,
           percentile_cont(0.99) within group (order by e2e)         as p99,
           avg((e2e >= 3)::int)                                      as over3,
           avg((e2e < 1.5)::int)                                     as under1_5
      from r
  ),
  per_session as (
    select r.session_id,
           count(*)                                                  as n,
           percentile_cont(0.5) within group (order by e2e)          as p50,
           max(e2e)                                                  as max,
           count(*) filter (where e2e >= 3)                          as slow
      from r group by r.session_id
  )
  select jsonb_build_object(
    'n',        q.n,
    'sessions', q.sessions,
    'p50',      q.p50,
    'p90',      q.p90,
    'p99',      q.p99,
    'over3',    q.over3,
    'under1_5', q.under1_5,
    'typical',  (select jsonb_build_object('eot', avg(eot), 'llm', avg(llm), 'tts', avg(tts), 'other', avg(other), 'n', count(*))
                   from r where r.e2e < q.p90),
    'slow',     (select jsonb_build_object('eot', avg(eot), 'llm', avg(llm), 'tts', avg(tts), 'other', avg(other), 'n', count(*))
                   from r where r.e2e >= q.p90),
    'daily',    coalesce((
                  select jsonb_agg(jsonb_build_object('d', d, 'n', n, 'p50', p50, 'p90', p90) order by d)
                    from (select (to_timestamp(t) at time zone p_tz)::date as d,
                                 count(*) as n,
                                 percentile_cont(0.5) within group (order by e2e) as p50,
                                 percentile_cont(0.9) within group (order by e2e) as p90
                            from r group by 1) x
                ), '[]'::jsonb),
    -- 0.5 s bins from 0 to 8 s, then one overflow bin (bin 16 = 8 s+)
    'hist',     coalesce((
                  select jsonb_agg(jsonb_build_object('b', b, 'n', n) order by b)
                    from (select least(floor(e2e / 0.5)::int, 16) as b, count(*) as n from r group by 1) x
                ), '[]'::jsonb),
    'worst',    coalesce((
                  select jsonb_agg(jsonb_build_object(
                           'id', ps.session_id, 'name', s.candidate_name, 'created_at', s.created_at,
                           'n', ps.n, 'p50', ps.p50, 'max', ps.max, 'slow', ps.slow) order by ps.p50 desc)
                    from (select * from per_session where n >= 4 order by p50 desc limit 6) ps
                    join public.sessions s on s.id = ps.session_id
                ), '[]'::jsonb)
  )
  from q;
$$;
revoke execute on function public.response_time_stats(uuid, timestamptz, timestamptz, text) from public, anon, authenticated;
grant execute on function public.response_time_stats(uuid, timestamptz, timestamptz, text) to service_role;

create function public.flag_counts(p_workspace uuid, p_from timestamptz default null, p_to timestamptz default null)
returns table (type text, n bigint)
language sql stable
as $$
  select f.type, count(*)::bigint
  from public.flags f
  where f.workspace_id = p_workspace
    and (p_from is null or f.ts >= p_from)
    and (p_to   is null or f.ts <= p_to)
  group by f.type
  order by count(*) desc;
$$;
revoke execute on function public.flag_counts(uuid, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.flag_counts(uuid, timestamptz, timestamptz) to service_role;

-- PostgREST picks up the new signatures.
notify pgrst, 'reload schema';
