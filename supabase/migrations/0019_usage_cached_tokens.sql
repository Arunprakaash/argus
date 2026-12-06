-- 0019: cost uses LiveKit's price list, which bills cached input tokens at their
-- own (lower) rate, so the dashboard usage rollup also sums input_cached_tokens.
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
                          where status = 'active'
                            and ended_at is null
                            and updated_at >= now() - p_idle),
    'usage',            coalesce((select jsonb_agg(to_jsonb(usage)) from usage), '[]'::jsonb)
  );
$$;

revoke execute on function public.dashboard_stats(timestamptz, interval) from public, anon, authenticated;
grant execute on function public.dashboard_stats(timestamptz, interval) to service_role;
