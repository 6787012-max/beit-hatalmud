-- migration_gemara.sql — "מפת הסוגיה" (gemara/): סוגיות, הגשות, RLS ושתי פונקציות RPC לתלמיד אנונימי.
-- ⚠️ לא הורץ. להריץ ב-SQL Editor של Supabase אחרי schema.sql ו-policies.sql
--    (תלוי ב-public.my_role() וב-public.is_admin() משם). הקובץ אידמפוטנטי: אפשר להריץ שוב.
--
-- עקרון: anon לא ניגש לטבלאות בכלל. תלמיד עובד רק דרך gm_get_task / gm_submit_attempt (security definer).
-- הביאורים של הרב נשמרים בתוך answer (answer.notes / answer.opts), בלי עמודות נוספות.
-- טיוטות: סוגיה יכולה להישמר בלי פתרון (answer = '{}' או רק {"opts":{...}}), active=false וללא task_code.
-- הפעלה (active=true) אפשרית רק עם פתרון שלם וקוד משימה (check gm_sugyot_active_complete למטה).
-- תרגול חופשי: answer.opts.practice=true מאפשר הפעלה בלי פתרון (עם task_code), וההגשות בלי ציון (score = null).
-- answer.opts.credit='wd' = טקסט מהספרייה המובנית (מציג שורת קרדיט לתלמיד).

-- ===== טבלאות =====
create table if not exists public.gm_sugyot (
  id              uuid primary key default gen_random_uuid(),
  title           text not null check (char_length(title) between 1 and 200),
  source          text check (source is null or char_length(source) <= 200),
  body            text not null check (char_length(body) between 1 and 20000),
  mode            text not null default 'simple' check (mode in ('simple','full')),
  show_hints      boolean not null default true,
  check_each_step boolean not null default true,
  instructions    text check (instructions is null or char_length(instructions) <= 1000),
  -- חיתוכים, סוגים, רמות, וגם notes (ביאור לכל יחידה, עד 600 תווים כל אחד) ו-opts
  answer          jsonb not null check (jsonb_typeof(answer) = 'object' and octet_length(answer::text) <= 120000),
  task_code       text unique check (task_code is null or task_code ~ '^[0-9]{6}$'),
  active          boolean not null default false,   -- טיוטה עד שמפעילים
  created_by      uuid default auth.uid(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create table if not exists public.gm_attempts (
  id           uuid primary key default gen_random_uuid(),
  sugya_id     uuid not null references public.gm_sugyot(id) on delete cascade,
  student_name text not null check (char_length(student_name) between 1 and 80),
  class_name   text check (class_name is null or char_length(class_name) <= 40),
  score        int  check (score between 0 and 100),   -- null = תרגול חופשי (בלי ציון)
  stars        jsonb check (stars is null or octet_length(stars::text) <= 200),
  tries        int  check (tries is null or tries between 0 and 10000),
  seconds      int  check (seconds is null or seconds between 0 and 86400),
  work         jsonb check (work is null or octet_length(work::text) <= 51200),
  created_at   timestamptz not null default now()
);
create index if not exists gm_attempts_sugya_idx on public.gm_attempts (sugya_id, created_at desc);
create index if not exists gm_attempts_name_idx  on public.gm_attempts (sugya_id, lower(student_name), created_at);

-- טיוטה אפשרית (answer ריק), אבל סוגיה פעילה חייבת קוד משימה ופתרון עם cuts/types/levels ו-types לא ריק.
-- (שלמות מלאה, כלומר סוג לכל יחידה, נבדקת בצד הלקוח; כאן מגן מינימלי נגד הפעלה של טיוטה ריקה.)
alter table public.gm_sugyot alter column active set default false;
-- תרגול חופשי: ציון יכול להיות null (לטבלאות שנוצרו לפני השינוי)
alter table public.gm_attempts alter column score drop not null;
alter table public.gm_sugyot drop constraint if exists gm_sugyot_active_complete;
alter table public.gm_sugyot add constraint gm_sugyot_active_complete check (
  not active or (
    task_code is not null
    and (
      coalesce((answer->'opts'->>'practice') = 'true', false)      -- תרגול חופשי: אין צורך בפתרון
      or (
        answer ? 'cuts' and answer ? 'types' and answer ? 'levels'
        and jsonb_typeof(answer->'types') = 'object' and answer->'types' <> '{}'::jsonb
      )
    )
  )
);

-- updated_at אוטומטי
create or replace function public.gm_touch() returns trigger
  language plpgsql set search_path = public as
$$ begin new.updated_at := now(); return new; end $$;
drop trigger if exists gm_sugyot_touch on public.gm_sugyot;
create trigger gm_sugyot_touch before update on public.gm_sugyot
  for each row execute function public.gm_touch();

-- ===== הרשאות טבלאות: anon ו-public בלי כלום =====
revoke all on public.gm_sugyot  from public, anon;
revoke all on public.gm_attempts from public, anon;
grant select, insert, update, delete on public.gm_sugyot  to authenticated;
grant select, delete                 on public.gm_attempts to authenticated;

-- ===== RLS =====
alter table public.gm_sugyot  enable row level security;
alter table public.gm_attempts enable row level security;

-- סוגיות: כל איש צוות פעיל קורא/יוצר/מעדכן; מחיקה רק ליוצר או למנהל
drop policy if exists gm_sug_sel on public.gm_sugyot;
create policy gm_sug_sel on public.gm_sugyot for select to authenticated
  using (public.my_role() is not null);
drop policy if exists gm_sug_ins on public.gm_sugyot;
create policy gm_sug_ins on public.gm_sugyot for insert to authenticated
  with check (public.my_role() is not null and created_by = auth.uid());
drop policy if exists gm_sug_upd on public.gm_sugyot;
create policy gm_sug_upd on public.gm_sugyot for update to authenticated
  using (public.my_role() is not null)
  with check (public.my_role() is not null);
drop policy if exists gm_sug_del on public.gm_sugyot;
create policy gm_sug_del on public.gm_sugyot for delete to authenticated
  using (created_by = auth.uid() or public.is_admin());

-- הגשות: קריאה לצוות, מחיקה למנהל. אין insert/update ישיר — רק דרך gm_submit_attempt.
drop policy if exists gm_att_sel on public.gm_attempts;
create policy gm_att_sel on public.gm_attempts for select to authenticated
  using (public.my_role() is not null);
drop policy if exists gm_att_del on public.gm_attempts;
create policy gm_att_del on public.gm_attempts for delete to authenticated
  using (public.is_admin());

-- ===== RPC לתלמיד (אנונימי) =====
-- מחזיר רק סוגיה פעילה לפי קוד. כולל answer כי הבדיקה בצד הלקוח. בלי created_by.
create or replace function public.gm_get_task(p_code text) returns jsonb
  language plpgsql stable security definer set search_path = public as
$$
declare r jsonb;
begin
  if p_code is null or p_code !~ '^[0-9]{6}$' then return null; end if;
  select jsonb_build_object(
           'id', s.id, 'title', s.title, 'source', s.source, 'body', s.body, 'mode', s.mode,
           'show_hints', s.show_hints, 'check_each_step', s.check_each_step,
           'instructions', s.instructions, 'answer', s.answer, 'task_code', s.task_code)
    into r
    from public.gm_sugyot s
   where s.task_code = p_code and s.active;
  return r;   -- null אם אין
end
$$;

-- שליחת הגשה: אימות אורכים וטווחים, סוגיה פעילה, ומגבלה נגד הצפה.
create or replace function public.gm_submit_attempt(
  p_code text, p_name text, p_class text, p_score int, p_stars jsonb,
  p_tries int, p_seconds int, p_work jsonb) returns jsonb
  language plpgsql security definer set search_path = public as
$$
declare
  v_id   uuid;
  v_prac boolean;
  v_name text := btrim(coalesce(p_name, ''));
  v_cls  text := nullif(btrim(coalesce(p_class, '')), '');
  v_new  uuid;
begin
  if p_code is null or p_code !~ '^[0-9]{6}$' then raise exception 'gm_bad_input'; end if;
  if char_length(v_name) < 1 or char_length(v_name) > 80 then raise exception 'gm_bad_input'; end if;
  if v_cls is not null and char_length(v_cls) > 40 then raise exception 'gm_bad_input'; end if;
  if p_tries is null or p_tries < 0 or p_tries > 10000 then raise exception 'gm_bad_input'; end if;
  if p_seconds is null or p_seconds < 0 or p_seconds > 86400 then raise exception 'gm_bad_input'; end if;
  if p_stars is not null and (jsonb_typeof(p_stars) <> 'object' or octet_length(p_stars::text) > 200) then raise exception 'gm_bad_input'; end if;
  if p_work  is not null and (jsonb_typeof(p_work)  <> 'object' or octet_length(p_work::text)  > 51200) then raise exception 'gm_bad_input'; end if;

  select s.id, coalesce((s.answer->'opts'->>'practice') = 'true', false) into v_id, v_prac
    from public.gm_sugyot s where s.task_code = p_code and s.active;
  if v_id is null then raise exception 'gm_not_found'; end if;
  -- ציון: בטווח 0-100; null מותר רק בסוגיית תרגול חופשי
  if p_score is null then
    if not v_prac then raise exception 'gm_bad_input'; end if;
  elsif p_score < 0 or p_score > 100 then raise exception 'gm_bad_input'; end if;

  -- לא יותר מ-30 הגשות לאותו שם+סוגיה ביום
  if (select count(*) from public.gm_attempts a
       where a.sugya_id = v_id and lower(a.student_name) = lower(v_name)
         and a.created_at > now() - interval '1 day') >= 30 then
    raise exception 'gm_rate_limited';
  end if;
  -- הגנה כללית: לא יותר מ-600 הגשות לסוגיה בשעה (מול הצפה בשמות שונים)
  if (select count(*) from public.gm_attempts a
       where a.sugya_id = v_id and a.created_at > now() - interval '1 hour') >= 600 then
    raise exception 'gm_busy';
  end if;

  insert into public.gm_attempts (sugya_id, student_name, class_name, score, stars, tries, seconds, work)
  values (v_id, v_name, v_cls, p_score, p_stars, p_tries, p_seconds, p_work)
  returning id into v_new;
  return jsonb_build_object('ok', true, 'id', v_new);
end
$$;

-- ⚠️ חובה revoke מ-public (אחרת anon מקבל הרשאה דרך PUBLIC, כמו שקרה ב-email_by_name)
revoke all on function public.gm_get_task(text) from public;
revoke all on function public.gm_submit_attempt(text, text, text, int, jsonb, int, int, jsonb) from public;
grant execute on function public.gm_get_task(text) to anon, authenticated;
grant execute on function public.gm_submit_attempt(text, text, text, int, jsonb, int, int, jsonb) to anon, authenticated;
revoke all on function public.gm_touch() from public;
