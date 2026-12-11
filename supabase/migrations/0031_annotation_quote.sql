-- A note started from a transcript selection keeps the words it is about.
-- Like at_sec, only a thread's first note carries one. The length limit matches
-- NOTE_QUOTE_MAX in lib/notes.ts.

alter table public.annotations
  add column if not exists quote text,
  add constraint annotations_quote_len check (quote is null or char_length(quote) between 1 and 500),
  add constraint annotations_only_threads_quote check (parent_id is null or quote is null);
