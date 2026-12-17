-- migration_mivchanim.sql — "בודק מבחנים" (mivchanim/): מבחנים, דפי תלמידים, קריאה, ציונים ויומן שינויים.
-- ⚠️ להריץ אחרי schema.sql ו-policies.sql (תלוי ב-public.is_staff() וב-public.is_admin()). אידמפוטנטי.
--
-- עקרונות:
--  • anon לא ניגש לאף טבלה (revoke all מ-public ומ-anon). רק צוות פעיל (is_staff) קורא וכותב.
--  • תמונות המבחנים (base64 JPEG) נשמרות בטבלה נפרדת ex_pages, כמו student_photos. הסיבה: הטבלה
--    הראשית ex_submissions נשארת קלה לשאילתות רשימה, והתמונות נטענות רק כשפותחים מבחן.
--    אין bucket פרטי: הדפוס הקיים באתר לתמונות הוא base64 בטבלה, ושום שלב לא צריך URL חתום
--    (וקישור חתום נחסם בנטפרי, לפי CLAUDE.md).
--  • הערך הסופי של ציון = teacher_score אם הרב הזין, אחרת ai_score. כל שינוי של הרב נרשם ב-ex_grade_log.

-- ===== מבחנים =====
create table if not exists public.ex_exams (
  id           uuid primary key default gen_random_uuid(),
  title        text not null check (char_length(title) between 1 and 200),
  subject      text check (subject is null or char_length(subject) <= 120),
  grade        text check (grade is null or char_length(grade) <= 60),
  -- שאלות: [{n, text, answer, principle, max, notes}] — התשובה והעיקרון כותב הרב בלבד
  questions    jsonb not null default '[]'::jsonb
                 check (jsonb_typeof(questions) = 'array' and octet_length(questions::text) <= 200000),
  form_image   text check (form_image is null or octet_length(form_image) <= 3000000),  -- טופס ריק (base64, אופציונלי)
  active       boolean not null default true,
  created_by   uuid default auth.uid(),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- ===== הגשות (מבחן אחד של תלמיד אחד) =====
create table if not exists public.ex_submissions (
  id            uuid primary key default gen_random_uuid(),
  exam_id       uuid not null references public.ex_exams(id) on delete cascade,
  student_name  text not null check (char_length(student_name) between 1 and 120),
  class_name    text check (class_name is null or char_length(class_name) <= 60),
  status        text not null default 'pending' check (status in ('pending','auto','approved')),
  -- קריאה: {answers:[{q,text,confidence,unclear:[]}]} — מה שהתלמיד כתב, בלי תיקונים
  read_json     jsonb check (read_json is null or octet_length(read_json::text) <= 200000),
  -- בדיקה: [{q, verdict, score, reason, missing, good, check}] + שדות הרב: teacher_score, teacher_note
  grades        jsonb not null default '[]'::jsonb
                  check (jsonb_typeof(grades) = 'array' and octet_length(grades::text) <= 200000),
  total         numeric,
  created_by    uuid default auth.uid(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists ex_sub_exam_idx on public.ex_submissions (exam_id, class_name, student_name);

-- ===== דפי הגשה (תמונות) =====
create table if not exists public.ex_pages (
  id             uuid primary key default gen_random_uuid(),
  submission_id  uuid not null references public.ex_submissions(id) on delete cascade,
  page_no        int not null check (page_no between 1 and 200),
  mime           text not null default 'image/jpeg' check (mime in ('image/jpeg','image/png')),
  data           text not null check (octet_length(data) <= 2000000),   -- base64 בלי הקידומת data:
  created_at     timestamptz not null default now(),
  unique (submission_id, page_no)
);

-- ===== יומן שינויים של הרב (נרשם לפני/אחרי) =====
create table if not exists public.ex_grade_log (
  id             uuid primary key default gen_random_uuid(),
  submission_id  uuid not null references public.ex_submissions(id) on delete cascade,
  q              int not null,
  field          text not null check (field in ('read_text','teacher_score','teacher_note','status')),
  old_value      text,
  new_value      text,
  by_user        uuid default auth.uid(),
  at             timestamptz not null default now()
);
create index if not exists ex_log_sub_idx on public.ex_grade_log (submission_id, at);

-- ===== updated_at אוטומטי =====
create or replace function public.ex_touch() returns trigger
  language plpgsql set search_path = public as
$$ begin new.updated_at := now(); return new; end $$;
drop trigger if exists ex_exams_touch on public.ex_exams;
create trigger ex_exams_touch before update on public.ex_exams
  for each row execute function public.ex_touch();
drop trigger if exists ex_sub_touch on public.ex_submissions;
create trigger ex_sub_touch before update on public.ex_submissions
  for each row execute function public.ex_touch();

-- ===== הרשאות טבלאות: anon ו-public בלי כלום =====
revoke all on public.ex_exams, public.ex_submissions, public.ex_pages, public.ex_grade_log from public, anon;
grant select, insert, update, delete on public.ex_exams, public.ex_submissions, public.ex_pages to authenticated;
grant select, insert on public.ex_grade_log to authenticated;

-- ===== RLS =====
alter table public.ex_exams        enable row level security;
alter table public.ex_submissions  enable row level security;
alter table public.ex_pages        enable row level security;
alter table public.ex_grade_log    enable row level security;

-- מבחנים: כל איש צוות פעיל קורא ויוצר/מעדכן; מחיקה ליוצר או למנהל
drop policy if exists ex_exams_sel on public.ex_exams;
create policy ex_exams_sel on public.ex_exams for select to authenticated
  using (public.is_staff());
drop policy if exists ex_exams_ins on public.ex_exams;
create policy ex_exams_ins on public.ex_exams for insert to authenticated
  with check (public.is_staff() and created_by = auth.uid());
drop policy if exists ex_exams_upd on public.ex_exams;
create policy ex_exams_upd on public.ex_exams for update to authenticated
  using (public.is_staff()) with check (public.is_staff());
drop policy if exists ex_exams_del on public.ex_exams;
create policy ex_exams_del on public.ex_exams for delete to authenticated
  using (created_by = auth.uid() or public.is_admin());

-- הגשות: כל איש צוות פעיל קורא, יוצר ומעדכן; מחיקה ליוצר או למנהל
drop policy if exists ex_sub_sel on public.ex_submissions;
create policy ex_sub_sel on public.ex_submissions for select to authenticated
  using (public.is_staff());
drop policy if exists ex_sub_ins on public.ex_submissions;
create policy ex_sub_ins on public.ex_submissions for insert to authenticated
  with check (public.is_staff() and created_by = auth.uid());
drop policy if exists ex_sub_upd on public.ex_submissions;
create policy ex_sub_upd on public.ex_submissions for update to authenticated
  using (public.is_staff()) with check (public.is_staff());
drop policy if exists ex_sub_del on public.ex_submissions;
create policy ex_sub_del on public.ex_submissions for delete to authenticated
  using (created_by = auth.uid() or public.is_admin());

-- דפים: נגישים לכל איש צוות פעיל; נכתבים רק אם ההגשה קיימת (FK) ו-is_staff
drop policy if exists ex_pages_sel on public.ex_pages;
create policy ex_pages_sel on public.ex_pages for select to authenticated
  using (public.is_staff());
drop policy if exists ex_pages_ins on public.ex_pages;
create policy ex_pages_ins on public.ex_pages for insert to authenticated
  with check (public.is_staff());
drop policy if exists ex_pages_del on public.ex_pages;
create policy ex_pages_del on public.ex_pages for delete to authenticated
  using (public.is_staff());

-- יומן: קריאה וכתיבה לצוות בלבד. בלי update/delete (היומן לא נמחק ולא משתנה)
drop policy if exists ex_log_sel on public.ex_grade_log;
create policy ex_log_sel on public.ex_grade_log for select to authenticated
  using (public.is_staff());
drop policy if exists ex_log_ins on public.ex_grade_log;
create policy ex_log_ins on public.ex_grade_log for insert to authenticated
  with check (public.is_staff() and by_user = auth.uid());
