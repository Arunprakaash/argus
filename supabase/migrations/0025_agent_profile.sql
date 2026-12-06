-- 0025: agent profiles.
--
-- How Argus reads a workspace's agent (flag tools, completion, its own coverage
-- judge, the AI review rules) is now a per-workspace setting instead of being
-- hardwired to Sia. Presets live in supabase/functions/_shared/agent-profile.ts;
-- the row stores only which preset (plus any overrides).
--
-- Every workspace that exists today was built around Sia, so each gets the Sia
-- preset. New workspaces start generic (no row). Safe to re-run.

insert into public.workspace_settings (workspace_id, key, value)
select id, 'agent_profile', '{"version": 1, "preset": "sia"}'::jsonb
from public.workspaces
on conflict (workspace_id, key) do nothing;
