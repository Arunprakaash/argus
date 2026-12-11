-- Hardening from the December audit.
--
-- 1. profiles: a signed-in user could read every user's email and change their
--    own (invitations match people by profile email). The app reads profiles
--    with the service role only, so users now see just their own row and edit none.
-- 2. Analysis jobs: enqueue_analysis skips a session that already has a job
--    waiting, sessions the stale sweeper closes are analysed, a job that keeps
--    failing can be archived, and sessions.alerted_at makes alerts go out once.
-- 3. Edge Functions are called with the CRON_SECRET bearer (they now reject
--    anonymous calls). Its value and the functions' base URL live in Vault, read
--    by one helper, public.call_edge_function, instead of being repeated inline.
-- 4. Ingest idempotency: events and flags get a content hash (dedupe_key) that is
--    unique per session, so a retried batch doesn't duplicate rows. Existing rows
--    keep a null key (nulls never conflict).
--
-- Before applying, create the two Vault secrets (values are not in this file):
--   select vault.create_secret('<CRON_SECRET>', 'cron_secret',
--     'Bearer the database sends to Edge Functions; same value as their CRON_SECRET');
--   select vault.create_secret('https://<project-ref>.functions.supabase.co', 'functions_url',
--     'Base URL of this project''s Edge Functions');
--
-- The unique indexes are built CONCURRENTLY, so run the last two statements
-- on their own, outside a transaction.

-- ── 1. profiles ──────────────────────────────────────────────────────────────────
drop policy if exists "profiles readable by authenticated" on public.profiles;
drop policy if exists "profiles update own" on public.profiles;
create policy "profiles readable by self"
  on public.profiles for select
  to authenticated using (auth.uid() = id);

-- ── 3. calling Edge Functions ────────────────────────────────────────────────────
do $$
begin
  if (select count(*) from vault.secrets where name in ('cron_secret', 'functions_url')) <> 2 then
    raise exception 'create the cron_secret and functions_url Vault secrets first (see the header)';
  end if;
end $$;

create or replace function public.call_edge_function(fn text, body jsonb default '{}'::jsonb)
returns bigint language sql security definer
set search_path = public, net, vault as $$
  select net.http_post(
    url     := (select decrypted_secret from vault.decrypted_secrets where name = 'functions_url') || '/' || fn,
    body    := body,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')
    )
  );
$$;
revoke execute on function public.call_edge_function(text, jsonb) from public, anon, authenticated;
grant execute on function public.call_edge_function(text, jsonb) to service_role;

-- ── 2. analysis jobs ─────────────────────────────────────────────────────────────
alter table public.sessions add column if not exists alerted_at timestamptz;

-- A job still waiting in the queue (unread, or failed and due for a retry) will
-- analyse the session's latest data, so a second one is redundant. A job being
-- processed right now (vt in the future) may have read older data: queue anew.
-- (pgmq sets vt from clock_timestamp(), so compare with that, not now().)
-- A non-silent job is still queued behind a silent one so the session alerts.
create or replace function public.enqueue_analysis(job jsonb)
returns bigint language plpgsql security definer
set search_path = pgmq, public as $$
declare
  mid bigint;
begin
  select q.msg_id into mid
    from pgmq.q_analysis_jobs q
   where q.message->>'sessionId' = job->>'sessionId'
     and q.vt <= clock_timestamp()
     and (coalesce((job->>'silent')::boolean, false) or not coalesce((q.message->>'silent')::boolean, false))
   limit 1;
  if mid is not null then
    return mid;
  end if;
  select pgmq.send('analysis_jobs', job) into mid;
  perform public.call_edge_function('analyze');
  return mid;
end;
$$;
revoke execute on function public.enqueue_analysis(jsonb) from public, anon, authenticated;
grant execute on function public.enqueue_analysis(jsonb) to service_role;

create or replace function public.archive_analysis_job(msg_id bigint)
returns boolean language sql security definer
set search_path = pgmq, public as $$
  select pgmq.archive('analysis_jobs', msg_id);
$$;
revoke execute on function public.archive_analysis_job(bigint) from public, anon, authenticated;
grant execute on function public.archive_analysis_job(bigint) to service_role;

-- Same rules as 0016, and every session it ends is queued for analysis.
create or replace function public.close_stale_sessions(p_idle interval default '15 minutes')
returns integer language sql security definer
set search_path = public as $$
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
    returning id, room_name
  ),
  queued as (
    select public.enqueue_analysis(jsonb_build_object('sessionId', id, 'roomName', room_name)) from closed
  )
  select count(*)::int from queued;
$$;
revoke execute on function public.close_stale_sessions(interval) from public, anon, authenticated;
grant execute on function public.close_stale_sessions(interval) to service_role;

-- The cron jobs call the functions through the helper (same names, so these replace them).
select cron.schedule('drain-analysis-jobs', '*/5 * * * *', $$ select public.call_edge_function('analyze'); $$);
select cron.schedule('purge-old-sessions', '0 2 * * *', $$ select public.call_edge_function('purge'); $$);

-- ── 4. ingest idempotency ────────────────────────────────────────────────────────
alter table public.events add column if not exists dedupe_key text;
alter table public.flags  add column if not exists dedupe_key text;

create unique index concurrently if not exists events_session_dedupe_key on public.events (session_id, dedupe_key);
create unique index concurrently if not exists flags_session_dedupe_key on public.flags (session_id, dedupe_key);
