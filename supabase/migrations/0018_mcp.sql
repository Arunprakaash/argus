-- MCP server (/api/mcp): audit log, API key permissions, flag counts, and the
-- Supabase Auth access-token hook that binds OAuth tokens to the MCP server.

-- ── Audit log + rate limiting ─────────────────────────────────────────────
-- One row per MCP tool call / resource read. Also the source for the per-caller
-- rate limit (lib/mcp/audit.ts). Purged with sessions (cascade) and by age
-- (functions/purge).
create table if not exists public.mcp_calls (
  id              bigint generated always as identity primary key,
  principal_kind  text not null check (principal_kind in ('user', 'key')),
  principal_id    text not null,
  principal_label text,
  client_id       text,
  tool            text not null,
  session_id      uuid references public.sessions(id) on delete cascade,
  ok              boolean not null,
  ms              integer,
  created_at      timestamptz not null default now()
);
create index if not exists mcp_calls_principal_time_idx on public.mcp_calls (principal_id, created_at desc);
create index if not exists mcp_calls_created_idx on public.mcp_calls (created_at);
alter table public.mcp_calls enable row level security; -- service role only

-- ── API key permissions ───────────────────────────────────────────────────
-- Values are lib/mcp/permissions.ts PERMISSIONS. Existing keys get read access.
alter table public.api_keys
  add column if not exists scopes text[] not null default array['sessions:read', 'transcripts:read'];

-- ── Flag counts for list_flags ────────────────────────────────────────────
create or replace function public.flag_counts(p_from timestamptz default null)
returns table (type text, n bigint)
language sql stable
as $$
  select f.type, count(*)::bigint
  from public.flags f
  where p_from is null or f.ts >= p_from
  group by f.type
  order by count(*) desc;
$$;
revoke execute on function public.flag_counts(timestamptz) from public, anon, authenticated;

-- ── OAuth audience binding (MCP spec: tokens must name the MCP server) ─────
-- Supabase issues aud "authenticated". For tokens minted through the OAuth
-- server (they carry client_id) this hook adds the MCP server's URI, read
-- from settings key 'mcp_oauth' -> {"resource": "https://<app>/api/mcp"}.
-- Enable it in Dashboard → Authentication → Hooks → Customize Access Token.
insert into public.settings (key, value) values ('mcp_oauth', '{"resource": null}'::jsonb)
on conflict (key) do nothing;

create or replace function public.mcp_access_token_hook(event jsonb)
returns jsonb
language plpgsql
stable
as $$
declare
  claims   jsonb := event->'claims';
  resource text;
  aud      jsonb;
begin
  if coalesce(claims->>'client_id', event->>'client_id', '') = '' then
    return event; -- not an OAuth-server token (e.g. a dashboard session)
  end if;

  select s.value->>'resource' into resource from public.settings s where s.key = 'mcp_oauth';
  if resource is null or resource = '' then
    return event;
  end if;

  aud := case jsonb_typeof(claims->'aud')
           when 'array'  then claims->'aud'
           when 'string' then jsonb_build_array(claims->'aud')
           else '[]'::jsonb
         end;
  if not aud ? resource then
    aud := aud || jsonb_build_array(resource);
  end if;
  return jsonb_set(event, '{claims,aud}', aud);
end;
$$;

grant usage on schema public to supabase_auth_admin;
grant execute on function public.mcp_access_token_hook(jsonb) to supabase_auth_admin;
revoke execute on function public.mcp_access_token_hook(jsonb) from public, anon, authenticated;
grant select on table public.settings to supabase_auth_admin;
drop policy if exists "auth admin reads mcp_oauth" on public.settings;
create policy "auth admin reads mcp_oauth" on public.settings
  as permissive for select to supabase_auth_admin
  using (key = 'mcp_oauth');
