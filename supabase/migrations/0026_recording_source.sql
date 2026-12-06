-- Call videos move from one deployment-wide bucket (INTERVIEW_S3_* / AWS_* env)
-- to a per-workspace recording source in workspace_settings: each workspace
-- names its bucket and the metadata field holding the video URL, and brings its
-- own read-only credentials (entered in Settings → Agent; never in a migration).
--
-- Backfill: a workspace whose sessions already carry S3 video URLs gets that
-- bucket and region from its newest URL. Credentials stay blank, so its videos
-- play once an admin adds a key.

insert into public.workspace_settings (workspace_id, key, value)
select distinct on (s.workspace_id)
  s.workspace_id,
  'recording_source',
  jsonb_build_object(
    'field', 'recording_url',
    'bucket', m[1],
    'region', coalesce(m[2], 'us-east-1'),
    'access_key_id', '',
    'secret_access_key', ''
  )
from public.sessions s
cross join lateral regexp_match(s.metadata->>'recording_url', '^https?://([a-z0-9.-]+?)\.s3(?:\.([a-z0-9-]+))?\.amazonaws\.com/') as m
where s.metadata ? 'recording_url' and m is not null
order by s.workspace_id, s.created_at desc
on conflict (workspace_id, key) do nothing;
