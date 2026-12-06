-- 0024: @mentions in session notes.
--
-- A note's text carries mentions as <@user-id> tokens (rendered as the
-- person's current name). Each mention of someone other than the author is a
-- row here: it drives that person's inbox (unread until they open it) and the
-- mention email. Deleting the note deletes its mentions.

create table public.note_mentions (
  id            uuid primary key default gen_random_uuid(),
  annotation_id uuid not null references public.annotations(id) on delete cascade,
  workspace_id  uuid not null references public.workspaces(id) on delete cascade,
  user_id       uuid not null references auth.users(id) on delete cascade,
  actor_id      uuid references auth.users(id) on delete set null,
  created_at    timestamptz not null default now(),
  read_at       timestamptz,
  unique (annotation_id, user_id)
);
create index note_mentions_inbox_idx on public.note_mentions (user_id, created_at desc);

alter table public.note_mentions enable row level security;
grant select, insert, update, delete on public.note_mentions to service_role;

-- Realtime delivers a row only to whoever could SELECT it: the mentioned person.
grant select on public.note_mentions to authenticated;
create policy "people read their own mentions" on public.note_mentions
  for select to authenticated
  using (user_id = (select auth.uid()));

alter publication supabase_realtime add table public.note_mentions;
