-- 0023: organization logo.
--
-- A logo is either an uploaded image (public bucket org-logos, written only by
-- the server with the service role) or a pasted image URL. Shown in the
-- sidebar switcher and settings.

alter table public.organizations
  add column logo_url text check (logo_url is null or (logo_url ~ '^https?://' and length(logo_url) <= 2048));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('org-logos', 'org-logos', true, 524288,
        array['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/svg+xml'])
on conflict (id) do nothing;
