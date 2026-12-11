-- 0028: saved views, notes at a moment, test cases.
--
-- Saved views: a named Sessions filter (the filter part of the list's query
-- string). Personal to whoever saved it, or shared with the workspace.
--
-- Notes at a moment: a thread can pin a time in the call (seconds from its
-- start); the note then jumps the replay there. Replies don't pin times.
--
-- Test cases: a call worth keeping, with what the agent should have done. The
-- transcript is copied in when saved, so a test case outlives the session
-- (retention purge sets session_id to null).

-- ── Saved views ──────────────────────────────────────────────────────────────
create table public.saved_views (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  owner_id     uuid not null references auth.users(id) on delete cascade,
  name         text not null check (char_length(name) between 1 and 60),
  query        text not null check (char_length(query) <= 2000),
  shared       boolean not null default false,
  created_at   timestamptz not null default now()
);
create index saved_views_workspace_idx on public.saved_views (workspace_id, created_at);

alter table public.saved_views enable row level security;
grant select, insert, update, delete on public.saved_views to service_role;

-- ── Notes at a moment ────────────────────────────────────────────────────────
alter table public.annotations
  add column at_sec real,
  add constraint annotations_at_sec_valid check (at_sec is null or at_sec >= 0),
  add constraint annotations_only_threads_pin check (parent_id is null or at_sec is null);

-- ── Test cases ───────────────────────────────────────────────────────────────
create table public.test_cases (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  session_id   uuid references public.sessions(id) on delete set null,
  name         text not null check (char_length(name) between 1 and 120),
  expected     text not null default '' check (char_length(expected) <= 5000),
  snapshot     jsonb not null,
  created_by   uuid references auth.users(id) on delete set null,
  created_at   timestamptz not null default now(),
  unique (workspace_id, session_id)
);
create index test_cases_workspace_idx on public.test_cases (workspace_id, created_at desc);
-- Keeps the purge's cascade from sessions cheap.
create index test_cases_session_idx on public.test_cases (session_id) where session_id is not null;

alter table public.test_cases enable row level security;
grant select, insert, update, delete on public.test_cases to service_role;
