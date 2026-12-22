-- После 07_fix_list_items.sql. Схему и её привязки правит только автор.
begin;
create table public.openings (
  id uuid primary key,
  project_id uuid not null references public.projects(id) on delete cascade,
  author_id uuid not null references auth.users(id) on delete cascade,
  number text not null check (length(number) between 1 and 32),
  floor text not null check (length(floor) <= 32),
  vertical boolean not null,
  layers jsonb not null check (jsonb_typeof(layers) = 'array' and jsonb_array_length(layers) between 1 and 100),
  places jsonb not null default '[]' check (jsonb_typeof(places) = 'array'),
  created_at bigint not null,
  updated_at bigint not null,
  deleted boolean not null default false,
  server_updated_at timestamptz not null default now()
);
create index openings_project on public.openings(project_id, server_updated_at);
create trigger openings_keep_latest before insert or update on public.openings
  for each row execute function public.keep_latest();
alter table public.openings enable row level security;
grant select, insert, update on public.openings to authenticated;
create policy openings_read on public.openings for select to authenticated
  using (public.is_member(project_id));
create policy openings_add on public.openings for insert to authenticated
  with check (author_id = (select auth.uid()) and public.is_member(project_id));
create policy openings_edit on public.openings for update to authenticated
  using (author_id = (select auth.uid()) and public.is_member(project_id))
  with check (author_id = (select auth.uid()) and public.is_member(project_id));
alter publication supabase_realtime add table public.openings;
commit;
