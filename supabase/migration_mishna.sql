-- migration_mishna.sql — "משנה בעל פה" (mishna/): מבחני שינון בהקלטה, הגשות, אודיו, RLS ו-RPC לתלמיד אנונימי.
-- תלוי ב-public.my_role() וב-public.is_admin() (schema.sql / policies.sql). הקובץ אידמפוטנטי: אפשר להריץ שוב.
--
-- עקרון: anon לא ניגש לטבלאות בכלל. תלמיד עובד רק דרך mt_get_task / mt_start_attempt / mt_finish_attempt
-- (security definer). בתלמיד אין חשבון, לכן כל הגשה מזוהה בכרטיס (ticket) חד-פעמי שנוצר בשרת:
-- הלקוח מקבל את הכרטיס המלא, והמסד שומר רק את ה-hash שלו (sha256). פונקציית ה-Edge mishna-eval
-- משתמשת באותו כרטיס כדי לתמלל ולשמור אודיו (עם service role).
--
-- ⚠️ הקובץ הזה הורץ ידנית דרך Management API (tools/_sb.py), כמו המיגרציות הקודמות.

-- ===== טבלאות =====
create table if not exists public.mt_tests (
  id          uuid primary key default gen_random_uuid(),
  title       text not null check (char_length(title) between 1 and 200),
  source      text check (source is null or char_length(source) <= 200),
  body        text not null check (char_length(body) between 1 and 20000),
  task_code   text unique check (task_code is null or task_code ~ '^[0-9]{6}$'),
  -- allowStudy (לימוד לפני המבחן), attemptsMax (1-50), targetWpm (40-200)
  settings    jsonb not null default '{}'::jsonb
              check (jsonb_typeof(settings) = 'object' and octet_length(settings::text) <= 2000),
  active      boolean not null default false,
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint mt_tests_active_complete check (not active or task_code is not null)
);

create table if not exists public.mt_attempts (
  id           uuid primary key default gen_random_uuid(),
  test_id      uuid not null references public.mt_tests(id) on delete cascade,
  student_name text not null check (char_length(student_name) between 1 and 80),
  class_name   text check (class_name is null or char_length(class_name) <= 40),
  ticket_hash  text not null unique check (ticket_hash ~ '^[0-9a-f]{64}$'),
  status       text not null default 'started' check (status in ('started','done')),
  started_at   timestamptz not null default now(),
  expires_at   timestamptz not null,
  finished_at  timestamptz,
  focus_lost   int not null default 0 check (focus_lost between 0 and 1000),
  result       jsonb check (result is null or (jsonb_typeof(result) = 'object' and octet_length(result::text) <= 80000)),
  created_at   timestamptz not null default now()
);
create index if not exists mt_attempts_test_idx on public.mt_attempts (test_id, lower(student_name), started_at);

-- אודיו להשמעה למורה: WAV דחוס (8kHz, 8-bit), עד כ-1.2MB (כ-2 דקות)
create table if not exists public.mt_audio (
  attempt_id uuid primary key references public.mt_attempts(id) on delete cascade,
  mime       text not null default 'audio/wav' check (char_length(mime) <= 40),
  data       bytea not null check (octet_length(data) between 1 and 1200000),
  created_at timestamptz not null default now()
);

-- updated_at אוטומטי
create or replace function public.mt_touch() returns trigger
  language plpgsql set search_path = public as
$$ begin new.updated_at := now(); return new; end $$;
drop trigger if exists mt_tests_touch on public.mt_tests;
create trigger mt_tests_touch before update on public.mt_tests
  for each row execute function public.mt_touch();

-- ===== הרשאות טבלאות: anon ו-public בלי כלום =====
revoke all on public.mt_tests    from public, anon;
revoke all on public.mt_attempts from public, anon;
revoke all on public.mt_audio    from public, anon;
grant select, insert, update, delete on public.mt_tests    to authenticated;
grant select, delete                 on public.mt_attempts to authenticated;
grant select, delete                 on public.mt_audio    to authenticated;

-- ===== RLS =====
alter table public.mt_tests    enable row level security;
alter table public.mt_attempts enable row level security;
alter table public.mt_audio    enable row level security;

-- מבחנים: כל איש צוות פעיל קורא/יוצר/מעדכן; מחיקה ליוצר או למנהל
drop policy if exists mt_tests_sel on public.mt_tests;
create policy mt_tests_sel on public.mt_tests for select to authenticated
  using (public.my_role() is not null);
drop policy if exists mt_tests_ins on public.mt_tests;
create policy mt_tests_ins on public.mt_tests for insert to authenticated
  with check (public.my_role() is not null and created_by = auth.uid());
drop policy if exists mt_tests_upd on public.mt_tests;
create policy mt_tests_upd on public.mt_tests for update to authenticated
  using (public.my_role() is not null)
  with check (public.my_role() is not null);
drop policy if exists mt_tests_del on public.mt_tests;
create policy mt_tests_del on public.mt_tests for delete to authenticated
  using (created_by = auth.uid() or public.is_admin());

-- הגשות ואודיו: קריאה לצוות, מחיקה למנהל. אין כתיבה ישירה — רק דרך RPC או השרת.
drop policy if exists mt_att_sel on public.mt_attempts;
create policy mt_att_sel on public.mt_attempts for select to authenticated
  using (public.my_role() is not null);
drop policy if exists mt_att_del on public.mt_attempts;
create policy mt_att_del on public.mt_attempts for delete to authenticated
  using (public.is_admin());
drop policy if exists mt_aud_sel on public.mt_audio;
create policy mt_aud_sel on public.mt_audio for select to authenticated
  using (public.my_role() is not null);
drop policy if exists mt_aud_del on public.mt_audio;
create policy mt_aud_del on public.mt_audio for delete to authenticated
  using (public.is_admin());

-- ===== RPC לתלמיד (אנונימי) =====

-- 1. מידע על המבחן לפני התחלה. הטקסט נשלח רק אם המורה התיר לימוד מראש.
create or replace function public.mt_get_task(p_code text, p_name text) returns jsonb
  language plpgsql stable security definer set search_path = public as
$$
declare
  v_t   public.mt_tests%rowtype;
  v_nm  text := btrim(coalesce(p_name, ''));
  v_done int := 0;
begin
  if p_code is null or p_code !~ '^[0-9]{6}$' then return null; end if;
  select * into v_t from public.mt_tests where task_code = p_code and active;
  if not found then return null; end if;
  if char_length(v_nm) between 1 and 80 then
    select count(*) into v_done from public.mt_attempts a
     where a.test_id = v_t.id and a.status = 'done' and lower(a.student_name) = lower(v_nm);
  end if;
  return jsonb_build_object(
    'id', v_t.id, 'title', v_t.title, 'source', v_t.source,
    'allowStudy', coalesce((v_t.settings->>'allowStudy')::boolean, true),
    'attemptsMax', coalesce((v_t.settings->>'attemptsMax')::int, 3),
    'targetWpm', coalesce((v_t.settings->>'targetWpm')::int, 100),
    'attemptsDone', v_done,
    'body', case when coalesce((v_t.settings->>'allowStudy')::boolean, true) then v_t.body else null end
  );
end
$$;

-- 2. התחלת ניסיון: בודק מכסה, יוצר כרטיס חד-פעמי, ומחזיר את הטקסט לצורך ההשוואה בלקוח.
--    הטקסט חוזר ללקוח רק בזמן ההתחלה. (לא מונע העתקה ממי שרואה את התעבורה; מטרתו ממשק נקי, לא אבטחה חזקה.)
create or replace function public.mt_start_attempt(p_code text, p_name text, p_class text) returns jsonb
  language plpgsql security definer set search_path = public as
$$
declare
  v_t      public.mt_tests%rowtype;
  v_name   text := btrim(coalesce(p_name, ''));
  v_cls    text := nullif(btrim(coalesce(p_class, '')), '');
  v_max    int;
  v_done   int;
  v_ticket text;
  v_att    uuid;
  v_exp    timestamptz := now() + interval '1 hour';
begin
  if p_code is null or p_code !~ '^[0-9]{6}$' then raise exception 'mt_bad_input'; end if;
  if char_length(v_name) < 1 or char_length(v_name) > 80 then raise exception 'mt_bad_input'; end if;
  if v_cls is not null and char_length(v_cls) > 40 then raise exception 'mt_bad_input'; end if;

  select * into v_t from public.mt_tests where task_code = p_code and active;
  if not found then raise exception 'mt_not_found'; end if;

  v_max := coalesce((v_t.settings->>'attemptsMax')::int, 3);
  select count(*) into v_done from public.mt_attempts a
   where a.test_id = v_t.id and a.status = 'done' and lower(a.student_name) = lower(v_name);
  if v_done >= v_max then raise exception 'mt_attempts_over'; end if;

  -- מגבלת קצב: לא יותר מ-20 התחלות לשם ולמבחן בשעה, ולא יותר מ-600 לכל המבחן בשעה
  if (select count(*) from public.mt_attempts a
       where a.test_id = v_t.id and lower(a.student_name) = lower(v_name)
         and a.started_at > now() - interval '1 hour') >= 20 then
    raise exception 'mt_rate_limited';
  end if;
  if (select count(*) from public.mt_attempts a
       where a.test_id = v_t.id and a.started_at > now() - interval '1 hour') >= 600 then
    raise exception 'mt_busy';
  end if;

  -- כרטיס: 64 תווי hex מ-UUID אקראיים (מקור CSPRNG של Postgres); במסד נשמר רק ה-hash
  v_ticket := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  insert into public.mt_attempts (test_id, student_name, class_name, ticket_hash, expires_at)
  values (v_t.id, v_name, v_cls, encode(sha256(convert_to(v_ticket, 'utf8')), 'hex'), v_exp)
  returning id into v_att;

  return jsonb_build_object(
    'ticket', v_ticket, 'attemptId', v_att, 'expiresAt', v_exp,
    'title', v_t.title, 'source', v_t.source, 'body', v_t.body,
    'allowStudy', coalesce((v_t.settings->>'allowStudy')::boolean, true),
    'attemptsMax', v_max, 'attemptsDone', v_done,
    'targetWpm', coalesce((v_t.settings->>'targetWpm')::int, 100)
  );
end
$$;

-- 3. סיום ניסיון: מסמן את הכרטיס כ"נעשה" ושומר את התוצאה. כרטיס נעשה לא מתקבל שוב.
create or replace function public.mt_finish_attempt(p_ticket text, p_result jsonb, p_focus int) returns jsonb
  language plpgsql security definer set search_path = public as
$$
declare
  v_id uuid;
begin
  if p_ticket is null or p_ticket !~ '^[0-9a-f]{64}$' then raise exception 'mt_bad_input'; end if;
  if p_result is null or jsonb_typeof(p_result) <> 'object' or octet_length(p_result::text) > 80000 then
    raise exception 'mt_bad_input';
  end if;
  if p_focus is null or p_focus < 0 or p_focus > 1000 then raise exception 'mt_bad_input'; end if;

  update public.mt_attempts
     set status = 'done', finished_at = now(), result = p_result, focus_lost = p_focus
   where ticket_hash = encode(sha256(convert_to(p_ticket, 'utf8')), 'hex')
     and status = 'started' and expires_at > now()
  returning id into v_id;
  if v_id is null then raise exception 'mt_ticket_invalid'; end if;
  return jsonb_build_object('ok', true, 'id', v_id);
end
$$;

-- ⚠️ חובה revoke מ-public (אחרת anon מקבל הרשאה דרך PUBLIC)
revoke all on function public.mt_get_task(text, text) from public;
revoke all on function public.mt_start_attempt(text, text, text) from public;
revoke all on function public.mt_finish_attempt(text, jsonb, int) from public;
grant execute on function public.mt_get_task(text, text) to anon, authenticated;
grant execute on function public.mt_start_attempt(text, text, text) to anon, authenticated;
grant execute on function public.mt_finish_attempt(text, jsonb, int) to anon, authenticated;
revoke all on function public.mt_touch() from public;
revoke all on function public.mt_touch() from anon, authenticated;
