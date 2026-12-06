-- Профили и события согласий.
-- Применять через Supabase CLI: supabase db push (после supabase link).
-- RLS включён: каждая строка доступна только своему владельцу.

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text,
  locale text not null default 'ru',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own"
  on public.profiles for select
  to authenticated
  using ((select auth.uid()) = id);

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own"
  on public.profiles for insert
  to authenticated
  with check ((select auth.uid()) = id);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own"
  on public.profiles for update
  to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

drop policy if exists "profiles_delete_own" on public.profiles;
create policy "profiles_delete_own"
  on public.profiles for delete
  to authenticated
  using ((select auth.uid()) = id);

create table if not exists public.consent_events (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  document text not null check (document in ('terms', 'privacy')),
  document_version text not null,
  granted_at timestamptz not null default now(),
  user_agent text
);

alter table public.consent_events enable row level security;

drop policy if exists "consent_select_own" on public.consent_events;
create policy "consent_select_own"
  on public.consent_events for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "consent_insert_own" on public.consent_events;
create policy "consent_insert_own"
  on public.consent_events for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

-- Согласия — доказательство: менять и удалять их может только сервер/оператор.
revoke update, delete on public.consent_events from authenticated, anon;

create index if not exists consent_events_user_id_idx
  on public.consent_events (user_id, granted_at desc);

-- Профиль создаётся автоматически при регистрации.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'name', ''))
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
