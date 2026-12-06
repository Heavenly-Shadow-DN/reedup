-- 0002: Политика конфиденциальности как отдельный документ + доказательства согласий.
--
-- 1. consent_events.document получает третье значение 'privacy_policy'.
-- 2. При регистрации согласия из user_metadata записываются в consent_events:
--    это юридическое доказательство, а metadata пользователя он может менять.
-- 3. Имя профиля ограничено 80 символами на уровне базы.

-- --- Согласия -------------------------------------------------------------

alter table public.consent_events
  drop constraint if exists consent_events_document_check;

alter table public.consent_events
  add constraint consent_events_document_check
  check (document in ('terms', 'privacy', 'privacy_policy'));

-- --- Имя профиля ----------------------------------------------------------

update public.profiles
set display_name = left(display_name, 80)
where display_name is not null and char_length(display_name) > 80;

alter table public.profiles
  drop constraint if exists profiles_display_name_len;

alter table public.profiles
  add constraint profiles_display_name_len
  check (display_name is null or char_length(display_name) <= 80);

-- --- Регистрация: профиль + согласия -------------------------------------

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
begin
  insert into public.profiles (id, display_name)
  values (new.id, left(coalesce(meta ->> 'name', ''), 80))
  on conflict (id) do nothing;

  -- Пишем только один раз: повторный запуск триггера не должен дублировать
  -- юридически значимые события. Время фиксирует сервер: метаданные клиента
  -- можно подделать, а версии документов ограничиваем по длине.
  if not exists (select 1 from public.consent_events where user_id = new.id) then
    if coalesce(meta ->> 'consent_terms_version', '') <> '' then
      insert into public.consent_events (user_id, document, document_version, granted_at)
      values (new.id, 'terms', left(meta ->> 'consent_terms_version', 64), now());
    end if;

    if coalesce(meta ->> 'consent_privacy_version', '') <> '' then
      insert into public.consent_events (user_id, document, document_version, granted_at)
      values (new.id, 'privacy', left(meta ->> 'consent_privacy_version', 64), now());
    end if;

    if coalesce(meta ->> 'consent_privacy_policy_version', '') <> '' then
      insert into public.consent_events (user_id, document, document_version, granted_at)
      values (new.id, 'privacy_policy', left(meta ->> 'consent_privacy_policy_version', 64), now());
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
