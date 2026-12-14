-- migration_meds_parent_mail.sql — יומן מיילים להורים מלשונית "כדורים" (12/2026)
--
-- הכתיבה ליומן נעשית רק מהגשר (Apps Script, service key), לא מהדפדפן.
-- הקריאה: רק מי שעובר can_manage_meds() (מנהל, או perms ∋ 'meds').
-- אין הרשאת insert/update/delete ל-anon ולא ל-authenticated.

create table if not exists public.med_parent_mail_log (
  id           bigint generated always as identity primary key,
  student_id   bigint not null references public.students(id) on delete cascade,
  sent_by      uuid,
  recipients   text[] not null default '{}',
  subject      text not null,
  body         text not null,
  is_test      boolean not null default false,
  sent_count   integer not null default 0,
  failed_count integer not null default 0,
  created_at   timestamptz not null default now()
);

create index if not exists med_parent_mail_log_student_idx
  on public.med_parent_mail_log(student_id, created_at desc);

alter table public.med_parent_mail_log enable row level security;

-- ניקוי הרשאות ברירת המחדל של Supabase (אחרת anon/authenticated מקבלים הכל על טבלה חדשה)
revoke all on public.med_parent_mail_log from anon, authenticated;
grant select on public.med_parent_mail_log to authenticated;

drop policy if exists med_parent_mail_log_select on public.med_parent_mail_log;
create policy med_parent_mail_log_select on public.med_parent_mail_log
  for select to authenticated
  using (public.can_manage_meds());
