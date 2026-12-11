-- Workspace secrets move into Supabase Vault (encrypted at rest).
--
-- Some setting fields are credentials: the recording bucket's secret key and the
-- Slack and webhook URLs alerts are posted to. They were stored as plain JSON in
-- workspace_settings. Now:
--
--   workspace_setting_secret_fields  which fields of which setting are secret
--   workspace_setting_secrets        where each workspace's secret lives in Vault
--   upsert_workspace_setting         saves secret fields to Vault, the rest as before
--   read_workspace_setting           the setting with its secrets put back
--
-- Readers call read_workspace_setting, so the app sees the same value as before.
-- This migration copies existing secrets into Vault but leaves the plain copies,
-- so the running app keeps working until its new version is deployed; 0034
-- removes the plain copies after that deploy.

create table public.workspace_setting_secret_fields (
  key   text not null,
  field text not null,
  primary key (key, field)
);
insert into public.workspace_setting_secret_fields (key, field) values
  ('recording_source',            'secret_access_key'),
  ('slack_integration',           'webhook_url'),
  ('generic_webhook_integration', 'url');

create table public.workspace_setting_secrets (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  key          text not null,
  field        text not null,
  secret_id    uuid not null unique,
  primary key (workspace_id, key, field),
  foreign key (key, field) references public.workspace_setting_secret_fields (key, field)
);

-- Only the functions below touch these tables (they run as their owner).
alter table public.workspace_setting_secret_fields enable row level security;
alter table public.workspace_setting_secrets enable row level security;
revoke all on public.workspace_setting_secret_fields, public.workspace_setting_secrets from public, anon, authenticated;

-- A secret leaves Vault with its row (a field cleared, a workspace deleted).
create or replace function public.drop_workspace_setting_secret()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from vault.secrets where id = old.secret_id;
  return old;
end $$;
revoke execute on function public.drop_workspace_setting_secret() from public, anon, authenticated;

create trigger workspace_setting_secrets_drop
  after delete on public.workspace_setting_secrets
  for each row execute function public.drop_workspace_setting_secret();

-- Save one secret field; an empty value removes it.
create or replace function public.put_workspace_setting_secret(p_workspace uuid, p_key text, p_field text, p_value text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  if coalesce(p_value, '') = '' then
    delete from public.workspace_setting_secrets
     where workspace_id = p_workspace and key = p_key and field = p_field;
    return;
  end if;

  select secret_id into v_id from public.workspace_setting_secrets
   where workspace_id = p_workspace and key = p_key and field = p_field;
  if v_id is null then
    insert into public.workspace_setting_secrets (workspace_id, key, field, secret_id)
    values (p_workspace, p_key, p_field, vault.create_secret(
      p_value,
      format('workspace_setting:%s:%s:%s', p_workspace, p_key, p_field),
      'Argus workspace setting'));
  else
    perform vault.update_secret(v_id, p_value);
  end if;
end $$;
revoke execute on function public.put_workspace_setting_secret(uuid, text, text, text) from public, anon, authenticated, service_role;

-- Saving a setting: its secret fields go to Vault, the rest to workspace_settings.
-- A saved value is always the whole setting, so a secret field it leaves out is removed.
create or replace function public.upsert_workspace_setting(p_workspace uuid, p_key text, p_value jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_fields text[] := array(select field from public.workspace_setting_secret_fields where key = p_key);
  v_field  text;
begin
  if jsonb_typeof(p_value) = 'object' then
    foreach v_field in array v_fields loop
      perform public.put_workspace_setting_secret(p_workspace, p_key, v_field, p_value ->> v_field);
    end loop;
    p_value := p_value - v_fields;
  end if;

  insert into public.workspace_settings (workspace_id, key, value, updated_at)
  values (p_workspace, p_key, p_value, now())
  on conflict (workspace_id, key) do update set value = excluded.value, updated_at = now();
end $$;
revoke execute on function public.upsert_workspace_setting(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.upsert_workspace_setting(uuid, text, jsonb) to service_role;

-- Reading a setting: the stored value with its secrets from Vault; null when unset.
create or replace function public.read_workspace_setting(p_workspace uuid, p_key text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select s.value || coalesce((
    select jsonb_object_agg(x.field, d.decrypted_secret)
      from public.workspace_setting_secrets x
      join vault.decrypted_secrets d on d.id = x.secret_id
     where x.workspace_id = p_workspace and x.key = p_key
  ), '{}'::jsonb)
  from public.workspace_settings s
  where s.workspace_id = p_workspace and s.key = p_key;
$$;
revoke execute on function public.read_workspace_setting(uuid, text) from public, anon, authenticated;
grant execute on function public.read_workspace_setting(uuid, text) to service_role;

-- Copy the secrets already saved into Vault (the plain copies go in 0034).
select public.put_workspace_setting_secret(s.workspace_id, s.key, f.field, s.value ->> f.field)
  from public.workspace_settings s
  join public.workspace_setting_secret_fields f on f.key = s.key
 where jsonb_typeof(s.value) = 'object' and coalesce(s.value ->> f.field, '') <> '';
