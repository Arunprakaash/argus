-- The AI issue detector is retired (it raised more false findings than real
-- ones); the sessions strip counts completed sessions with missed fixed
-- questions instead. Same signature, so callers and grants are unchanged.
-- Past issue_detection rows stay in public.analyses.

create or replace function public.dashboard_stats(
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
    -- completed, yet the coverage re-check found fixed questions never asked
    'missed_questions', (select count(*)
                           from public.analyses a
                           join s on s.id = a.session_id
                          where s.status = 'completed'
                            and a.kind = 'coverage_recheck'
                            and a.status = 'done'
                            and jsonb_typeof(a.verdict->'missing') = 'array'
                            and jsonb_array_length(a.verdict->'missing') > 0),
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
