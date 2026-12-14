-- migration_meds_mail_prefs_urgent.sql — מייל הכדורים: ברירת מחדל לנמענים, כתובת בדיקה, כמות/ימים/דחוף (12/2026)
--
-- מה נוסף:
--   1. med_mail_prefs      — ברירת מחדל לתלמיד: אבא / אמא / שניהם.
--   2. med_mail_settings   — שורה אחת (id=1): כתובת לשליחת בדיקה. + היסטוריית שינויים.
--   3. med_parent_mail_log — עמודות: urgent, remaining_count, remaining_days, status.
--
-- הרשאות: הכל = can_manage_meds(). anon חסום לגמרי. הכתיבה ליומן נעשית מהגשר (service key).
-- אידמפוטנטי — בטוח להריץ שוב.

-- ───────────── 1. יומן: עמודות חדשות ─────────────
alter table public.med_parent_mail_log add column if not exists urgent boolean not null default false;
alter table public.med_parent_mail_log add column if not exists remaining_count integer;
alter table public.med_parent_mail_log add column if not exists remaining_days integer;
alter table public.med_parent_mail_log add column if not exists status text not null default 'sent';

alter table public.med_parent_mail_log drop constraint if exists med_parent_mail_log_status_check;
alter table public.med_parent_mail_log add constraint med_parent_mail_log_status_check
  check (status in ('sending','sent','partial','failed'));
alter table public.med_parent_mail_log drop constraint if exists med_parent_mail_log_remaining_check;
alter table public.med_parent_mail_log add constraint med_parent_mail_log_remaining_check
  check ((remaining_count is null or remaining_count between 0 and 999)
     and (remaining_days is null or remaining_days between 0 and 365));

-- ───────────── 2. ברירת מחדל לנמענים לכל תלמיד ─────────────
create table if not exists public.med_mail_prefs (
  student_id bigint primary key references public.students(id) on delete cascade,
  send_to    text not null check (send_to in ('both','father','mother')),
  updated_by uuid,
  updated_at timestamptz not null default now()
);

-- ───────────── 3. כתובת בדיקה (שורה אחת) + היסטוריה ─────────────
create table if not exists public.med_mail_settings (
  id         integer primary key check (id = 1),
  test_email text not null check (test_email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),
  updated_by uuid,
  updated_at timestamptz not null default now()
);

create table if not exists public.med_mail_settings_log (
  id         bigint generated always as identity primary key,
  changed_at timestamptz not null default now(),
  changed_by uuid,
  old_value  text,
  new_value  text
);

insert into public.med_mail_settings (id, test_email)
values (1, '6742853@gmail.com')
on conflict (id) do nothing;

-- updated_by / updated_at נקבעים בשרת (טריגר), לא מהלקוח
create or replace function public.med_mail_touch() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.updated_by := auth.uid();
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists med_mail_prefs_touch on public.med_mail_prefs;
create trigger med_mail_prefs_touch before insert or update on public.med_mail_prefs
  for each row execute function public.med_mail_touch();

drop trigger if exists med_mail_settings_touch on public.med_mail_settings;
create trigger med_mail_settings_touch before insert or update on public.med_mail_settings
  for each row execute function public.med_mail_touch();

-- היסטוריה: כל שינוי בכתובת הבדיקה נרשם (הפונקציה רצה כבעלים כדי לכתוב ליומן)
create or replace function public.med_mail_settings_hist() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.test_email is distinct from old.test_email then
    insert into public.med_mail_settings_log (changed_by, old_value, new_value)
    values (auth.uid(), old.test_email, new.test_email);
  end if;
  return new;
end $$;

drop trigger if exists med_mail_settings_hist_trg on public.med_mail_settings;
create trigger med_mail_settings_hist_trg after update on public.med_mail_settings
  for each row execute function public.med_mail_settings_hist();

-- ───────────── 4. RLS והרשאות ─────────────
alter table public.med_mail_prefs enable row level security;
alter table public.med_mail_settings enable row level security;
alter table public.med_mail_settings_log enable row level security;

revoke all on public.med_mail_prefs, public.med_mail_settings, public.med_mail_settings_log from anon, authenticated;
grant select, insert, update, delete on public.med_mail_prefs to authenticated;
grant select, update on public.med_mail_settings to authenticated;
grant select on public.med_mail_settings_log to authenticated;

drop policy if exists med_mail_prefs_all on public.med_mail_prefs;
create policy med_mail_prefs_all on public.med_mail_prefs
  for all to authenticated
  using (public.can_manage_meds()) with check (public.can_manage_meds());

drop policy if exists med_mail_settings_select on public.med_mail_settings;
create policy med_mail_settings_select on public.med_mail_settings
  for select to authenticated using (public.can_manage_meds());

drop policy if exists med_mail_settings_update on public.med_mail_settings;
create policy med_mail_settings_update on public.med_mail_settings
  for update to authenticated using (public.can_manage_meds()) with check (public.can_manage_meds());

drop policy if exists med_mail_settings_log_select on public.med_mail_settings_log;
create policy med_mail_settings_log_select on public.med_mail_settings_log
  for select to authenticated using (public.can_manage_meds());
