-- 0020: organizations and workspaces (expand step).
--
-- Organization  = a company account: its people, roles and invitations.
-- Workspace     = one monitored agent/environment inside an org. Every piece of
--                 interview data, every integration setting and every API key
--                 belongs to exactly one workspace.
--
-- Access
--   org role        owner | admin | member
--   workspace role  admin | reviewer | viewer
--   Org owners and admins act as admins of every workspace in their org; members
--   see only the workspaces they've been added to. Permissions per role live in
--   lib/permissions.ts.
--
-- Isolation
--   * The app reads and writes with the service role and scopes every query to
--     a workspace (lib/tenancy.ts). The database backs that up:
--   * child rows carry workspace_id with a composite FK to their session's
--     (id, workspace_id), so a row can never point into another workspace;
--   * the only table the browser reads directly (sessions, for Realtime) is
--     visible only to members of the row's workspace.
--
-- Rollout is expand → contract so live interviews keep ingesting while code
-- deploys: this migration adds everything and keeps the previous functions and
-- constraints working. 0021 removes them once the new code is live.

-- ── Slugs ─────────────────────────────────────────────────────────────────────
create or replace function public.is_valid_slug(s text)
returns boolean language sql immutable as $$
  select s ~ '^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$'
$$;

-- ── Organizations and workspaces ─────────────────────────────────────────────
create table public.organizations (
  id          uuid primary key default gen_random_uuid(),
  slug        text not null unique check (public.is_valid_slug(slug)),
  name        text not null check (length(btrim(name)) between 1 and 80),
  created_by  uuid references auth.users(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table public.workspaces (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations(id) on delete cascade,
  slug        text not null check (public.is_valid_slug(slug)),
  name        text not null check (length(btrim(name)) between 1 and 80),
  created_by  uuid references auth.users(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (org_id, slug),
  unique (id, org_id)            -- target of composite FKs below
);

create trigger organizations_touch_updated_at before update on public.organizations
  for each row execute function public.touch_updated_at();
create trigger workspaces_touch_updated_at before update on public.workspaces
  for each row execute function public.touch_updated_at();

-- ── Membership ────────────────────────────────────────────────────────────────
create table public.org_members (
  org_id      uuid not null references public.organizations(id) on delete cascade,
  user_id     uuid not null references auth.users(id) on delete cascade,
  role        text not null default 'member' check (role in ('owner', 'admin', 'member')),
  created_at  timestamptz not null default now(),
  primary key (org_id, user_id)
);
create index org_members_user_idx on public.org_members (user_id);

-- A workspace member must be a member of the workspace's org: both composite
-- FKs cascade, so leaving the org (or deleting the workspace) removes access.
create table public.workspace_members (
  workspace_id uuid not null,
  org_id       uuid not null,
  user_id      uuid not null,
  role         text not null default 'viewer' check (role in ('admin', 'reviewer', 'viewer')),
  created_at   timestamptz not null default now(),
  primary key (workspace_id, user_id),
  foreign key (workspace_id, org_id) references public.workspaces (id, org_id) on delete cascade,
  foreign key (org_id, user_id) references public.org_members (org_id, user_id) on delete cascade
);
create index workspace_members_user_idx on public.workspace_members (user_id);

-- An org always keeps at least one owner (deleting the org itself is fine).
create or replace function public.keep_an_owner()
returns trigger language plpgsql as $$
begin
  if old.role <> 'owner' or (tg_op = 'UPDATE' and new.role = 'owner') then
    return coalesce(new, old);
  end if;
  if not exists (select 1 from public.organizations where id = old.org_id) then
    return old;                              -- org is being deleted
  end if;
  if not exists (
    select 1 from public.org_members
     where org_id = old.org_id and role = 'owner' and user_id <> old.user_id
  ) then
    raise exception 'An organization needs at least one owner.' using errcode = 'check_violation';
  end if;
  return coalesce(new, old);
end;
$$;
create trigger org_members_keep_an_owner before update or delete on public.org_members
  for each row execute function public.keep_an_owner();

-- ── Invitations ───────────────────────────────────────────────────────────────
-- Argus is invite-only: a sign-up is accepted only for an email with a pending
-- invitation (see hook_before_user_created). The link carries a random token;
-- only its SHA-256 is stored.
create table public.org_invitations (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references public.organizations(id) on delete cascade,
  email        text not null check (email = lower(btrim(email)) and email like '%_@_%'),
  role         text not null default 'member' check (role in ('owner', 'admin', 'member')),
  token_hash   text not null unique,
  invited_by   uuid references auth.users(id) on delete set null,
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null,
  accepted_at  timestamptz,
  accepted_by  uuid references auth.users(id) on delete set null,
  revoked_at   timestamptz,
  unique (id, org_id)
);
-- one open invitation per email per org
create unique index org_invitations_open_idx on public.org_invitations (org_id, email)
  where accepted_at is null and revoked_at is null;
create index org_invitations_email_idx on public.org_invitations (email)
  where accepted_at is null and revoked_at is null;

-- Workspaces an invitation grants (for org members; owners/admins see all).
create table public.invitation_workspaces (
  invitation_id uuid not null,
  org_id        uuid not null,
  workspace_id  uuid not null,
  role          text not null check (role in ('admin', 'reviewer', 'viewer')),
  primary key (invitation_id, workspace_id),
  foreign key (invitation_id, org_id) references public.org_invitations (id, org_id) on delete cascade,
  foreign key (workspace_id, org_id) references public.workspaces (id, org_id) on delete cascade
);

-- ── Per-workspace settings ────────────────────────────────────────────────────
-- Integrations, alerts, LiveKit, semantic search. public.settings keeps only
-- deployment-wide keys (mcp_oauth, env_credentials_workspace).
create table public.workspace_settings (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  key          text not null,
  value        jsonb not null default '{}'::jsonb,
  updated_at   timestamptz not null default now(),
  primary key (workspace_id, key)
);

create or replace function public.upsert_workspace_setting(p_workspace uuid, p_key text, p_value jsonb)
returns void language sql security definer set search_path = public as $$
  insert into public.workspace_settings (workspace_id, key, value, updated_at)
  values (p_workspace, p_key, p_value, now())
  on conflict (workspace_id, key) do update set value = excluded.value, updated_at = now();
$$;
revoke execute on function public.upsert_workspace_setting(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.upsert_workspace_setting(uuid, text, jsonb) to service_role;

alter table public.organizations       enable row level security;
alter table public.workspaces          enable row level security;
alter table public.org_members         enable row level security;
alter table public.workspace_members   enable row level security;
alter table public.org_invitations     enable row level security;
alter table public.invitation_workspaces enable row level security;
alter table public.workspace_settings  enable row level security;

grant select, insert, update, delete on
  public.organizations, public.workspaces, public.org_members, public.workspace_members,
  public.org_invitations, public.invitation_workspaces, public.workspace_settings
  to service_role;

-- ── Existing data → the first org and workspace ──────────────────────────────
-- Named from the data itself (most common user email domain, most common agent
-- name); both can be renamed in Settings. Existing users join as members with
-- their old role in the workspace; an owner is assigned separately.
do $$
declare
  v_domain text;
  v_agent  text;
  v_org    uuid;
  v_ws     uuid;
begin
  if not exists (select 1 from public.sessions) and not exists (select 1 from public.profiles) then
    return;                                  -- fresh install: first user creates an org
  end if;

  select split_part(email, '@', 2) into v_domain
    from public.profiles where email like '%@%'
   group by 1 order by count(*) desc, 1 limit 1;
  select lower(agent_name) into v_agent
    from public.sessions where agent_name is not null
   group by 1 order by count(*) desc, 1 limit 1;

  insert into public.organizations (slug, name)
  values (
    coalesce(nullif(regexp_replace(lower(split_part(coalesce(v_domain, ''), '.', 1)), '[^a-z0-9-]', '', 'g'), ''), 'default'),
    coalesce(initcap(nullif(split_part(coalesce(v_domain, ''), '.', 1), '')), 'Default')
  )
  returning id into v_org;

  insert into public.workspaces (org_id, slug, name)
  values (
    v_org,
    coalesce(nullif(regexp_replace(coalesce(v_agent, ''), '[^a-z0-9-]', '', 'g'), ''), 'default'),
    coalesce(initcap(nullif(v_agent, '')), 'Default')
  )
  returning id into v_ws;

  insert into public.org_members (org_id, user_id, role)
  select v_org, p.id, case when p.role = 'admin' then 'admin' else 'member' end
    from public.profiles p;
  insert into public.workspace_members (workspace_id, org_id, user_id, role)
  select v_ws, v_org, p.id, case when p.role = 'admin' then 'admin' else 'reviewer' end
    from public.profiles p;

  insert into public.workspace_settings (workspace_id, key, value, updated_at)
  select v_ws, s.key, s.value, s.updated_at
    from public.settings s
   where s.key not in ('mcp_oauth');

  -- The deployment's own credentials (INGEST_API_KEY, LIVEKIT_API_KEY/SECRET)
  -- deliver into this workspace. Workspaces added later use workspace API keys.
  insert into public.settings (key, value)
  values ('env_credentials_workspace', jsonb_build_object('workspace_id', v_ws))
  on conflict (key) do update set value = excluded.value;
end;
$$;

-- Workspace that data authenticated with the deployment's own credentials
-- lands in. Null when not configured.
create or replace function public.env_credentials_workspace_id()
returns uuid language sql stable security definer set search_path = public as $$
  select nullif(value->>'workspace_id', '')::uuid from public.settings where key = 'env_credentials_workspace'
$$;
revoke execute on function public.env_credentials_workspace_id() from public, anon, authenticated;

-- ── workspace_id on tenant data ──────────────────────────────────────────────
-- Added with the backfill workspace as a constant default (metadata-only, no
-- table rewrite), then the default is swapped out:
--   sessions: env_credentials_workspace_id() until 0021, so the previous
--             deploy's ingest keeps working during the rollout;
--   children: inherit their session's workspace in a trigger.
do $$
declare
  v_ws uuid := public.env_credentials_workspace_id();
  t text;
begin
  execute format('alter table public.sessions add column workspace_id uuid not null default %L
                    references public.workspaces(id) on delete cascade', v_ws);
  foreach t in array array['events', 'transcript_turns', 'flags', 'recordings', 'analyses', 'annotations'] loop
    execute format('alter table public.%I add column workspace_id uuid not null default %L', t, v_ws);
  end loop;
  execute format('alter table public.api_keys add column workspace_id uuid not null default %L
                    references public.workspaces(id) on delete cascade', v_ws);
  -- audit rows may name no workspace (e.g. listing workspaces)
  alter table public.mcp_calls add column workspace_id uuid references public.workspaces(id) on delete cascade;
  update public.mcp_calls set workspace_id = v_ws where v_ws is not null;
end;
$$;
-- (On a fresh install the defaults above are null, which is fine: no rows.)

alter table public.sessions alter column workspace_id set default public.env_credentials_workspace_id();
alter table public.events           alter column workspace_id drop default;
alter table public.transcript_turns alter column workspace_id drop default;
alter table public.flags            alter column workspace_id drop default;
alter table public.recordings       alter column workspace_id drop default;
alter table public.analyses         alter column workspace_id drop default;
alter table public.annotations      alter column workspace_id drop default;
alter table public.api_keys         alter column workspace_id drop default;

alter table public.sessions add constraint sessions_id_workspace_key unique (id, workspace_id);
-- Room names are unique per workspace. The old global unique(room_name) stays
-- until 0021 so the previous deploy's upserts keep resolving.
create unique index sessions_workspace_room_idx on public.sessions (workspace_id, room_name);
create index sessions_workspace_created_idx on public.sessions (workspace_id, created_at desc);

create or replace function public.inherit_session_workspace()
returns trigger language plpgsql as $$
begin
  if new.workspace_id is null then
    select s.workspace_id into new.workspace_id from public.sessions s where s.id = new.session_id;
  end if;
  return new;
end;
$$;

do $$
declare t text;
begin
  foreach t in array array['events', 'transcript_turns', 'flags', 'recordings', 'analyses', 'annotations'] loop
    execute format('alter table public.%I add constraint %I foreign key (session_id, workspace_id)
                      references public.sessions (id, workspace_id) on delete cascade', t, t || '_session_workspace_fkey');
    -- the composite key replaces the single-column one (two FKs to sessions
    -- would make PostgREST embeds like sessions→flags ambiguous)
    execute format('alter table public.%I drop constraint if exists %I', t, t || '_session_id_fkey');
    execute format('create trigger %I before insert on public.%I
                      for each row execute function public.inherit_session_workspace()', t || '_inherit_workspace', t);
  end loop;
end;
$$;

create index flags_workspace_ts_idx       on public.flags (workspace_id, ts desc);
create index api_keys_workspace_idx       on public.api_keys (workspace_id);
create index mcp_calls_workspace_time_idx on public.mcp_calls (workspace_id, created_at desc);

-- Notes get a real author (the display text stays for old rows and API keys).
alter table public.annotations add column author_id uuid references auth.users(id) on delete set null;

-- ── Access helpers + Realtime visibility ─────────────────────────────────────
-- The caller's effective role in a workspace: org owners/admins are admins of
-- every workspace; members have their workspace role, or none.
create or replace function public.my_workspace_role(p_workspace uuid)
returns text language sql stable security definer set search_path = public as $$
  select case when om.role in ('owner', 'admin') then 'admin' else wm.role end
    from public.workspaces w
    join public.org_members om on om.org_id = w.org_id and om.user_id = (select auth.uid())
    left join public.workspace_members wm on wm.workspace_id = w.id and wm.user_id = om.user_id
   where w.id = p_workspace
$$;
revoke execute on function public.my_workspace_role(uuid) from public, anon;
grant execute on function public.my_workspace_role(uuid) to authenticated;

-- Realtime delivers a change only to subscribers who could SELECT the row.
grant select on public.sessions to authenticated;
drop policy if exists "authenticated users can read sessions" on public.sessions;
create policy "workspace members read sessions" on public.sessions
  for select to authenticated
  using (public.my_workspace_role(workspace_id) is not null);

-- ── Invite-only sign-up (Supabase Auth "Before User Created" hook) ───────────
-- Accepts a new user only when their email has a pending invitation, or while
-- the deployment has no organization yet (the first user creates one).
-- Enable in Dashboard → Authentication → Hooks → Before User Created.
create or replace function public.hook_before_user_created(event jsonb)
returns jsonb language plpgsql stable as $$
declare
  v_email text := lower(btrim(coalesce(event->'user'->>'email', '')));
begin
  if exists (
    select 1 from public.org_invitations
     where email = v_email and accepted_at is null and revoked_at is null and expires_at > now()
  ) or not exists (select 1 from public.organizations) then
    return '{}'::jsonb;
  end if;
  return jsonb_build_object('error', jsonb_build_object(
    'http_code', 403,
    'message', 'Argus is invite-only. Ask an admin of your organization to invite you.'));
end;
$$;
grant usage on schema public to supabase_auth_admin;
grant execute on function public.hook_before_user_created(jsonb) to supabase_auth_admin;
revoke execute on function public.hook_before_user_created(jsonb) from public, anon, authenticated;
grant select on public.org_invitations, public.organizations to supabase_auth_admin;
create policy "auth admin checks invitations" on public.org_invitations
  for select to supabase_auth_admin using (true);
create policy "auth admin checks orgs exist" on public.organizations
  for select to supabase_auth_admin using (true);

-- ── Membership changes that must be atomic ──────────────────────────────────
-- Accepting an invitation: join the org and its granted workspaces, never
-- lowering a role the user already has. The app proves the invitee owns the
-- email (link token + signed-in email) before calling this.
create or replace function public.accept_invitation(p_invitation uuid, p_user uuid, p_email text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  inv public.org_invitations;
  org_rank constant text[] := array['member', 'admin', 'owner'];
  ws_rank  constant text[] := array['viewer', 'reviewer', 'admin'];
begin
  select * into inv from public.org_invitations where id = p_invitation for update;
  if not found or inv.revoked_at is not null or inv.accepted_at is not null or inv.expires_at <= now() then
    raise exception 'This invitation is no longer valid.' using errcode = 'P0001';
  end if;
  if inv.email <> lower(btrim(p_email)) then
    raise exception 'This invitation was sent to a different email address.' using errcode = 'P0001';
  end if;

  insert into public.org_members (org_id, user_id, role) values (inv.org_id, p_user, inv.role)
  on conflict (org_id, user_id) do update set role = excluded.role
   where array_position(org_rank, excluded.role) > array_position(org_rank, org_members.role);

  insert into public.workspace_members (workspace_id, org_id, user_id, role)
  select iw.workspace_id, iw.org_id, p_user, iw.role
    from public.invitation_workspaces iw where iw.invitation_id = inv.id
  on conflict (workspace_id, user_id) do update set role = excluded.role
   where array_position(ws_rank, excluded.role) > array_position(ws_rank, workspace_members.role);

  update public.org_invitations set accepted_at = now(), accepted_by = p_user where id = inv.id;
  return inv.org_id;
end;
$$;
revoke execute on function public.accept_invitation(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.accept_invitation(uuid, uuid, text) to service_role;

-- A new org with its creator as owner and a first workspace. On a fresh
-- deployment that first workspace also receives the env-credentials data.
create or replace function public.create_organization(
  p_user uuid, p_org_slug text, p_org_name text, p_ws_slug text, p_ws_name text
)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_org uuid; v_ws uuid;
begin
  insert into public.organizations (slug, name, created_by)
  values (p_org_slug, btrim(p_org_name), p_user) returning id into v_org;
  insert into public.org_members (org_id, user_id, role) values (v_org, p_user, 'owner');
  insert into public.workspaces (org_id, slug, name, created_by)
  values (v_org, p_ws_slug, btrim(p_ws_name), p_user) returning id into v_ws;
  insert into public.settings (key, value)
  values ('env_credentials_workspace', jsonb_build_object('workspace_id', v_ws))
  on conflict (key) do nothing;
  return v_org;
end;
$$;
revoke execute on function public.create_organization(uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public.create_organization(uuid, text, text, text, text) to service_role;

-- ── Workspace-scoped versions of the stats functions ─────────────────────────
-- Same bodies as before plus a required p_workspace. The unscoped versions are
-- dropped in 0021.

create or replace function public.dashboard_stats(
  p_workspace uuid,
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
     where workspace_id = p_workspace
       and (p_from is null or created_at >= p_from)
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
revoke execute on function public.dashboard_stats(uuid, timestamptz, interval) from public, anon, authenticated;
grant execute on function public.dashboard_stats(uuid, timestamptz, interval) to service_role;

create or replace function public.response_time_stats(
  p_workspace uuid,
  p_from timestamptz default null,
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
revoke execute on function public.response_time_stats(uuid, timestamptz, text) from public, anon, authenticated;
grant execute on function public.response_time_stats(uuid, timestamptz, text) to service_role;

create or replace function public.flag_counts(p_workspace uuid, p_from timestamptz default null)
returns table (type text, n bigint)
language sql stable
as $$
  select f.type, count(*)::bigint
  from public.flags f
  where f.workspace_id = p_workspace
    and (p_from is null or f.ts >= p_from)
  group by f.type
  order by count(*) desc;
$$;
revoke execute on function public.flag_counts(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.flag_counts(uuid, timestamptz) to service_role;

create or replace function public.match_sessions(
  p_workspace     uuid,
  query_embedding vector(1536),
  match_count     int   default 8,
  match_threshold float default 0.25
)
returns table (
  id               uuid,
  room_name        text,
  status           text,
  completion_reason text,
  candidate_name   text,
  agent_name       text,
  interview_type   text,
  started_at       timestamptz,
  ended_at         timestamptz,
  duration_sec     float,
  created_at       timestamptz,
  similarity       float
)
language sql stable
as $$
  select
    s.id, s.room_name, s.status, s.completion_reason,
    s.candidate_name, s.agent_name, s.interview_type,
    s.started_at, s.ended_at, s.duration_sec, s.created_at,
    1 - (s.transcript_embedding <=> query_embedding) as similarity
  from public.sessions s
  where s.workspace_id = p_workspace
    and s.transcript_embedding is not null
    and 1 - (s.transcript_embedding <=> query_embedding) > match_threshold
  order by s.transcript_embedding <=> query_embedding
  limit match_count;
$$;
revoke execute on function public.match_sessions(uuid, vector, int, float) from public, anon, authenticated;
grant execute on function public.match_sessions(uuid, vector, int, float) to service_role;
