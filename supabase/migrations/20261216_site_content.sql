-- Site text and images edited in the admin («محتوى الموقع»). A row overrides one wording (key "t…",
-- from its original English + Arabic) or one image (key "img:/path"). Anyone can read; admins edit.
create table if not exists public.site_content (
  key text primary key,
  ar text,
  en text,
  image text,
  updated_at timestamptz not null default now()
);
alter table public.site_content enable row level security;
drop policy if exists "site_content: anyone reads" on public.site_content;
create policy "site_content: anyone reads" on public.site_content for select using (true);
drop policy if exists "site_content: admins edit" on public.site_content;
create policy "site_content: admins edit" on public.site_content for all to authenticated using (public.is_admin()) with check (public.is_admin());
grant select on public.site_content to anon, authenticated;
grant insert, update, delete on public.site_content to authenticated;
