-- Remove the plain copies of workspace secrets (they're in Vault since 0033).
-- Apply after the app and the analyze function read settings through
-- read_workspace_setting.

update public.workspace_settings s
   set value = s.value - array(select f.field from public.workspace_setting_secret_fields f where f.key = s.key),
       updated_at = now()
 where jsonb_typeof(s.value) = 'object'
   and exists (
     select 1 from public.workspace_setting_secret_fields f
      where f.key = s.key and s.value ? f.field
   );
