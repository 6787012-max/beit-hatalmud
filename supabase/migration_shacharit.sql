-- migration_shacharit.sql — "הגעה לתפילת שחרית": מעקב שבועי לפי פרשה (2026-12-22, בקשת יוסף)
--
-- מחליף את דפי הסימון של הרבנים (טבלה של תלמיד מול ימי השבוע, ולמטה סיכום שבועי בכתב).
--
-- שתי טבלאות:
--   shacharit_weeks  — שורה לכל שבוע (פרשה, תאריכים, אילו ימים נספרים, מקסימום).
--                      אין בה מידע על תלמידים, לכן קריאה לכל איש צוות פעיל.
--   shacharit_marks  — שורה לכל תלמיד לכל שבוע: הסימנים היומיים (jsonb, לפי סדר days),
--                      summary_written = הסיכום שנכתב ביד (הערך הקובע, לעולם לא נגזר),
--                      count_ok = מספר ה-✓ שנספרו מהסימנים (נשמר לצידו, להצגת אי-התאמה בלבד).
--
-- הרשאות הנתונים של התלמידים: אותו דפוס בדיוק כמו passport (can_see_student).
-- הוספת שבוע: מנהל / מחנך / מלמד. עריכה ומחיקה של שבוע: מנהל בלבד.
-- אידמפוטנטי — בטוח להריץ שוב.

create table if not exists public.shacharit_weeks (
  id          bigserial primary key,
  sort_order  int  not null,                         -- סדר השבועות במסך
  parasha     text not null,
  dates       text,                                  -- טקסט חופשי, למשל "ה-י כסלו"
  days        jsonb not null default '[]'::jsonb,    -- שמות הימים, לפי סדר הסימנים
  max_days    int  not null,                         -- המקסימום האפשרי בשבוע הזה
  created_by  uuid default auth.uid() references public.profiles(id),
  created_at  timestamptz not null default now(),
  constraint shacharit_weeks_order_uniq unique (sort_order),
  constraint shacharit_weeks_max check (max_days between 1 and 7)
);

create table if not exists public.shacharit_marks (
  id              bigserial primary key,
  week_id         bigint not null references public.shacharit_weeks(id) on delete cascade,
  student_id      bigint not null references public.students(id) on delete cascade,
  marks           jsonb  not null default '[]'::jsonb,   -- ["✓","","ק",...] לפי days
  summary_written int,                                   -- הסיכום שנכתב ביד: הערך הקובע
  count_ok        int,                                   -- ספירת ה-✓ מהסימנים (להשוואה בלבד)
  created_by      uuid default auth.uid() references public.profiles(id),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint shacharit_marks_uniq unique (week_id, student_id),
  constraint shacharit_marks_range check (
    (summary_written is null or summary_written between 0 and 7) and
    (count_ok        is null or count_ok        between 0 and 7)
  )
);

create index if not exists shacharit_marks_student_idx on public.shacharit_marks(student_id);
create index if not exists shacharit_marks_week_idx    on public.shacharit_marks(week_id);

alter table public.shacharit_weeks enable row level security;
alter table public.shacharit_marks enable row level security;

-- שבועות: קריאה לכל צוות פעיל; הוספה לתפקידים שמזינים; שינוי ומחיקה למנהל.
drop policy if exists shacharit_weeks_read on public.shacharit_weeks;
create policy shacharit_weeks_read on public.shacharit_weeks for select to authenticated
  using (public.is_staff());

drop policy if exists shacharit_weeks_ins on public.shacharit_weeks;
create policy shacharit_weeks_ins on public.shacharit_weeks for insert to authenticated
  with check (public.my_role() in ('מנהל', 'מחנך', 'מלמד'));

drop policy if exists shacharit_weeks_upd on public.shacharit_weeks;
create policy shacharit_weeks_upd on public.shacharit_weeks for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists shacharit_weeks_del on public.shacharit_weeks;
create policy shacharit_weeks_del on public.shacharit_weeks for delete to authenticated
  using (public.is_admin());

-- סימנים: בדיוק כמו passport.
drop policy if exists shacharit_marks_all on public.shacharit_marks;
create policy shacharit_marks_all on public.shacharit_marks for all to authenticated
  using (public.can_see_student(student_id))
  with check (public.can_see_student(student_id));

revoke all on public.shacharit_weeks from anon;
revoke all on public.shacharit_marks from anon;
grant select, insert, update, delete on public.shacharit_weeks to authenticated;
grant select, insert, update, delete on public.shacharit_marks to authenticated;
grant usage, select on sequence public.shacharit_weeks_id_seq to authenticated;
grant usage, select on sequence public.shacharit_marks_id_seq to authenticated;

-- updated_at מתעדכן לבד. פונקציית טריגר: לא להריץ ישירות, ולכן בלי הרשאה ל-PUBLIC.
create or replace function public.shacharit_touch() returns trigger
language plpgsql set search_path = public as $$
begin
  new.updated_at = now();
  return new;
end $$;
revoke all on function public.shacharit_touch() from public;

drop trigger if exists shacharit_touch_trg on public.shacharit_marks;
create trigger shacharit_touch_trg before update on public.shacharit_marks
  for each row execute function public.shacharit_touch();
