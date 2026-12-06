-- 0021: notes are threads.
--
-- A top-level note starts a thread; replies attach to it. Threads are one
-- level deep: a reply can't be replied to (you reply in the thread instead).
-- A thread can be resolved and reopened; replies can't.

alter table public.annotations
  add column parent_id   uuid,
  add column resolved_at timestamptz,
  add column resolved_by uuid references auth.users(id) on delete set null,
  add constraint annotations_only_threads_resolve check (parent_id is null or (resolved_at is null and resolved_by is null));

-- A reply lives on the same session as its thread; deleting a thread deletes
-- its replies.
alter table public.annotations add constraint annotations_id_session_key unique (id, session_id);
alter table public.annotations add constraint annotations_parent_fkey
  foreign key (parent_id, session_id) references public.annotations (id, session_id) on delete cascade;
create index annotations_parent_idx on public.annotations (parent_id) where parent_id is not null;

create or replace function public.annotations_one_level()
returns trigger language plpgsql as $$
begin
  if new.parent_id is not null and exists (
    select 1 from public.annotations where id = new.parent_id and parent_id is not null
  ) then
    raise exception 'Reply in the thread, not to a reply.' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
create trigger annotations_one_level before insert or update of parent_id on public.annotations
  for each row execute function public.annotations_one_level();
