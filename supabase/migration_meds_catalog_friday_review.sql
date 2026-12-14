-- migration_meds_catalog_friday_review.sql — לשונית "כדורים" (2026-12-14)
--
-- מה נוסף:
--   1. med_catalog        — קטלוג תרופות (ממפת קשב וריכוז + הוספות מהלשונית). כולל name_en.
--   2. med_options        — רשימות בחירה: זמן נטילה ואופן נטילה (עם "הוספה").
--   3. medications.friday / friday_only — עמודת יום שישי ("אותו כדור" / "כדור אחר").
--   4. med_save           — מעודכן: מקבל friday/friday_only, ושומר את הערכים הקיימים כשהשדה לא נשלח.
--   5. med_review_*       — פגישות מעקב: הערה לכל תלמיד, הערה כללית, ויומן לכל אחת.
--
-- הרשאות: כל הטבלאות החדשות = can_manage_meds() בלבד. anon חסום לגמרי.
-- אידמפוטנטי — בטוח להריץ שוב.

-- ───────────────────────────── 1. קטלוג תרופות ──────────────────────
create table if not exists public.med_catalog (
  id          bigserial primary key,
  name_he     text not null unique,
  name_en     text,
  aliases     text[] not null default '{}',
  hours       text,
  ingredient  text,
  grp         text,
  source      text,
  is_custom   boolean not null default false,
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now()
);

alter table public.med_catalog enable row level security;
drop policy if exists medcat_select on public.med_catalog;
drop policy if exists medcat_insert on public.med_catalog;
drop policy if exists medcat_update on public.med_catalog;
drop policy if exists medcat_delete on public.med_catalog;
create policy medcat_select on public.med_catalog for select to authenticated
  using (public.can_manage_meds());
create policy medcat_insert on public.med_catalog for insert to authenticated
  with check (public.can_manage_meds() and is_custom = true);
create policy medcat_update on public.med_catalog for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
create policy medcat_delete on public.med_catalog for delete to authenticated
  using (public.is_admin());
revoke all on public.med_catalog from anon, public;
grant select, insert, update, delete on public.med_catalog to authenticated;
grant usage, select on sequence public.med_catalog_id_seq to authenticated;

-- ───────────────────────────── 2. רשימות בחירה ──────────────────────
create table if not exists public.med_options (
  id        bigserial primary key,
  kind      text not null check (kind in ('take_time', 'take_how')),
  value     text not null,
  sort      int  not null default 0,
  is_custom boolean not null default false,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  unique (kind, value)
);

alter table public.med_options enable row level security;
drop policy if exists medopt_select on public.med_options;
drop policy if exists medopt_insert on public.med_options;
drop policy if exists medopt_update on public.med_options;
drop policy if exists medopt_delete on public.med_options;
create policy medopt_select on public.med_options for select to authenticated
  using (public.can_manage_meds());
create policy medopt_insert on public.med_options for insert to authenticated
  with check (public.can_manage_meds() and is_custom = true);
create policy medopt_update on public.med_options for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
create policy medopt_delete on public.med_options for delete to authenticated
  using (public.is_admin());
revoke all on public.med_options from anon, public;
grant select, insert, update, delete on public.med_options to authenticated;
grant usage, select on sequence public.med_options_id_seq to authenticated;

-- ───────────────────────────── 3. עמודות יום שישי ───────────────────
alter table public.medications add column if not exists friday text
  check (friday in ('same', 'other'));
alter table public.medications add column if not exists friday_only boolean not null default false;

-- ───────────────────────────── 4. med_save (מעודכן) ─────────────────
-- זהה לגרסה הקודמת, ועוד: friday / friday_only.
-- בעדכון: אם השדה לא נשלח ב-p_data, נשאר הערך הקיים (כך שקריאה ישנה לא מאפסת את יום שישי).
create or replace function public.med_save(
  p_op      text,
  p_student bigint,
  p_id      bigint default null,
  p_data    jsonb  default null,
  p_note    text   default null
)
returns bigint
language plpgsql security definer
set search_path = public
as $$
declare
  r public.medications;
  v_id bigint;
begin
  if not public.can_manage_meds() then
    raise exception 'אין הרשאה לניהול כדורים' using errcode = '42501';
  end if;
  if p_op not in ('insert', 'update', 'delete', 'status', 'note') then
    raise exception 'פעולה לא מוכרת: %', p_op;
  end if;

  perform set_config('app.med_note', coalesce(trim(p_note), ''), true);

  if p_op = 'insert' then
    r := jsonb_populate_record(null::public.medications, p_data);
    if coalesce(r.category, 'תרופה') <> 'תרופה' then
      raise exception 'הלשונית הזאת מיועדת לתרופות בלבד';
    end if;
    if nullif(trim(coalesce(r.name, '')), '') is null then
      raise exception 'חובה שם תרופה';
    end if;
    insert into public.medications
      (student_id, kind, category, name, details, purpose, dose, hours, take_time, take_how,
       side_during, side_after, second, dose2, hours2, notes, active, updated_on, source,
       friday, friday_only)
    values
      (p_student, 'תרופה', 'תרופה', r.name, null, r.purpose, r.dose, r.hours, r.take_time, r.take_how,
       r.side_during, r.side_after, coalesce(r.second, false), r.dose2, r.hours2, r.notes,
       coalesce(r.active, true), r.updated_on, coalesce(r.source, 'ידני'),
       r.friday, coalesce(r.friday_only, false))
    returning id into v_id;
    return v_id;

  elsif p_op = 'update' then
    r := jsonb_populate_record(null::public.medications, p_data);
    update public.medications m set
      name        = r.name,
      purpose     = r.purpose,
      dose        = r.dose,
      hours       = r.hours,
      take_time   = r.take_time,
      take_how    = r.take_how,
      side_during = r.side_during,
      side_after  = r.side_after,
      second      = coalesce(r.second, false),
      dose2       = r.dose2,
      hours2      = r.hours2,
      notes       = r.notes,
      active      = coalesce(r.active, true),
      updated_on  = r.updated_on,
      friday      = case when p_data ? 'friday' then r.friday else m.friday end,
      friday_only = case when p_data ? 'friday_only' then coalesce(r.friday_only, false) else m.friday_only end
    where m.id = p_id and m.student_id = p_student and m.category = 'תרופה';
    if not found then
      raise exception 'הרישום לא נמצא';
    end if;
    return p_id;

  elsif p_op = 'delete' then
    delete from public.medications
      where id = p_id and student_id = p_student and category = 'תרופה';
    if not found then
      raise exception 'הרישום לא נמצא';
    end if;
    return p_id;

  elsif p_op = 'status' then
    insert into public.student_med_status (student_id, status, note, updated_at, updated_by)
    values (p_student, p_data->>'status', nullif(p_data->>'note', ''), now(), auth.uid())
    on conflict (student_id) do update set
      status     = excluded.status,
      note       = excluded.note,
      updated_at = now(),
      updated_by = auth.uid();
    return null;

  else -- 'note': הערה חופשית בלי שינוי נתונים
    if nullif(trim(coalesce(p_note, '')), '') is null then
      raise exception 'חובה לכתוב הערה';
    end if;
    insert into public.medication_history
      (student_id, medication_id, kind, action, changed_by, changed_by_name, note)
    values (
      p_student, null, 'הערה', 'note', auth.uid(),
      coalesce((select p.name from public.profiles p where p.id = auth.uid()), 'מערכת'),
      trim(p_note));
    return null;
  end if;
end $$;

revoke all on function public.med_save(text, bigint, bigint, jsonb, text) from public, anon;
grant execute on function public.med_save(text, bigint, bigint, jsonb, text) to authenticated;

-- ───────────────────────────── 5. פגישות מעקב ───────────────────────
-- הערה לכל תלמיד (med_review_notes), הערה כללית אחת (med_review_general), ויומן לכל אחת.
-- updated_by / updated_at / updated_by_name נקבעים בשרת בטריגר (לא מהלקוח).
create table if not exists public.med_review_notes (
  student_id      bigint primary key references public.students(id) on delete cascade,
  note            text,
  updated_by      uuid,
  updated_by_name text,
  updated_at      timestamptz not null default now()
);

create table if not exists public.med_review_notes_history (
  id              bigserial primary key,
  student_id      bigint not null references public.students(id) on delete cascade,
  note            text,
  changed_by      uuid,
  changed_by_name text,
  changed_at      timestamptz not null default now()
);

create table if not exists public.med_review_general (
  id              int primary key check (id = 1),
  note            text,
  updated_by      uuid,
  updated_by_name text,
  updated_at      timestamptz not null default now()
);

create table if not exists public.med_review_general_history (
  id              bigserial primary key,
  note            text,
  changed_by      uuid,
  changed_by_name text,
  changed_at      timestamptz not null default now()
);

insert into public.med_review_general (id, note) values (1, null) on conflict (id) do nothing;

create or replace function public.med_review_stamp_fn()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  new.updated_by := auth.uid();
  new.updated_by_name := coalesce((select p.name from public.profiles p where p.id = auth.uid()), 'מערכת');
  new.updated_at := now();
  return new;
end $$;

create or replace function public.med_review_notes_hist_fn()
returns trigger
language plpgsql security definer
set search_path = public
as $$
declare
  v_name text := coalesce((select p.name from public.profiles p where p.id = auth.uid()), 'מערכת');
begin
  if tg_op = 'INSERT' then
    insert into public.med_review_notes_history (student_id, note, changed_by, changed_by_name)
    values (new.student_id, new.note, auth.uid(), v_name);
  elsif old.note is distinct from new.note then
    -- שומרים את הערך הקודם
    insert into public.med_review_notes_history (student_id, note, changed_by, changed_by_name)
    values (old.student_id, old.note, auth.uid(), v_name);
  end if;
  return new;
end $$;

create or replace function public.med_review_general_hist_fn()
returns trigger
language plpgsql security definer
set search_path = public
as $$
declare
  v_name text := coalesce((select p.name from public.profiles p where p.id = auth.uid()), 'מערכת');
begin
  if old.note is distinct from new.note then
    insert into public.med_review_general_history (note, changed_by, changed_by_name)
    values (old.note, auth.uid(), v_name);
  end if;
  return new;
end $$;

drop trigger if exists med_review_notes_stamp on public.med_review_notes;
create trigger med_review_notes_stamp before insert or update on public.med_review_notes
  for each row execute function public.med_review_stamp_fn();
drop trigger if exists med_review_notes_hist on public.med_review_notes;
create trigger med_review_notes_hist after insert or update on public.med_review_notes
  for each row execute function public.med_review_notes_hist_fn();

drop trigger if exists med_review_general_stamp on public.med_review_general;
create trigger med_review_general_stamp before update on public.med_review_general
  for each row execute function public.med_review_stamp_fn();
drop trigger if exists med_review_general_hist on public.med_review_general;
create trigger med_review_general_hist after update on public.med_review_general
  for each row execute function public.med_review_general_hist_fn();

alter table public.med_review_notes enable row level security;
alter table public.med_review_notes_history enable row level security;
alter table public.med_review_general enable row level security;
alter table public.med_review_general_history enable row level security;

drop policy if exists mrn_all on public.med_review_notes;
create policy mrn_all on public.med_review_notes for all to authenticated
  using (public.can_manage_meds()) with check (public.can_manage_meds());
drop policy if exists mrg_all on public.med_review_general;
create policy mrg_all on public.med_review_general for all to authenticated
  using (public.can_manage_meds()) with check (public.can_manage_meds());
drop policy if exists mrnh_read on public.med_review_notes_history;
create policy mrnh_read on public.med_review_notes_history for select to authenticated
  using (public.can_manage_meds());
drop policy if exists mrgh_read on public.med_review_general_history;
create policy mrgh_read on public.med_review_general_history for select to authenticated
  using (public.can_manage_meds());

revoke all on public.med_review_notes, public.med_review_general from anon, public;
revoke all on public.med_review_notes_history, public.med_review_general_history from anon, public;
grant select, insert, update, delete on public.med_review_notes, public.med_review_general to authenticated;
grant select on public.med_review_notes_history, public.med_review_general_history to authenticated;

-- ───────────────────────────── 6. זרע: קטלוג ──────────────────────────
-- מקור: "מפת קשב וריכוז". שעות מנורמלות לנמוך-גבוה. שמות בלי שעות: hours ריק.
insert into public.med_catalog (name_he, name_en, aliases, hours, ingredient, grp, source) values
('ריטלין',            'Ritalin',         '{ritalin}',                 '4 שעות',     'מתילפנידאט',  'מתילפנידאט', 'מפת קשב וריכוז'),
('ריטלין SR',         'Ritalin SR',      '{"ritalin sr"}',            '6-8 שעות',   'מתילפנידאט',  'מתילפנידאט', 'מפת קשב וריכוז'),
('ריטלין LA',         'Ritalin LA',      '{"ritalin la"}',            '8 שעות',     'מתילפנידאט',  'מתילפנידאט', 'מפת קשב וריכוז'),
('קונצרטה',           'Concerta',        '{concerta}',                '12 שעות',    'מתילפנידאט',  'מתילפנידאט', 'מפת קשב וריכוז'),
('פוקלין XR',         'Focalin XR',      '{"focalin xr",focalin}',    '8-10 שעות',  'מתילפנידאט',  'מתילפנידאט', 'מפת קשב וריכוז'),
('אדרל',              'Adderall',        '{adderall}',                '5-6 שעות',   'אמפטמינים',   'אמפטמינים',  'מפת קשב וריכוז'),
('אדרל XR',           'Adderall XR',     '{"adderall xr"}',           '12 שעות',    'אמפטמינים',   'אמפטמינים',  'מפת קשב וריכוז'),
('ויוואנס',           'Vyvanse',         '{vyvanse}',                 '12-13 שעות', 'אמפטמינים',   'אמפטמינים',  'מפת קשב וריכוז'),
('סטרטרה',            'Strattera',       '{strattera}',               '24 שעות',    'אטומוקסטין',  'לא ממריץ',   'מפת קשב וריכוז'),
('גואנפצין ER',       'Guanfacine ER',   '{"guanfacine er"}',         '24 שעות',    'גואנפצין',    'אלפא2-אגוניסט', 'מפת קשב וריכוז'),
('רפנידאט',           'Methylphenidate', '{methylphenidate}',         '4 שעות',     'מתילפנידאט',  'מתילפנידאט', 'מפת קשב וריכוז'),
('רפנידאט LA',        'Methylphenidate LA', '{"methylphenidate la"}', '8 שעות',     'מתילפנידאט',  'מתילפנידאט', 'מפת קשב וריכוז'),
('ריאבניר LA',        'Methylphenidate LA', '{}',                     '8 שעות',     'מתילפנידאט',  'מתילפנידאט', 'מפת קשב וריכוז'),
('רוביפן SR',         'Methylphenidate SR', '{}',                     '6-8 שעות',   'מתילפנידאט',  'מתילפנידאט', 'מפת קשב וריכוז'),
('פנידין',            'Methylphenidate ER', '{}',                     '12 שעות',    'מתילפנידאט',  'מתילפנידאט', 'מפת קשב וריכוז'),
('סנדוז',             'Methylphenidate ER', '{}',                     '12 שעות',    'מתילפנידאט',  'מתילפנידאט', 'מפת קשב וריכוז'),
('תרופן',             'Methylphenidate ER', '{}',                     '12 שעות',    'מתילפנידאט',  'מתילפנידאט', 'מפת קשב וריכוז'),
('מתילפנידאט-טבע',    'Methylphenidate', '{}',                        '12 שעות',    'מתילפנידאט',  'מתילפנידאט', 'מפת קשב וריכוז'),
('מטדקס XR',          NULL,              '{}',                        '8-10 שעות',  'מתילפנידאט',  'מתילפנידאט', 'מפת קשב וריכוז'),
('מיקודין',           NULL,              '{}',                        '8-10 שעות',  'מתילפנידאט',  'מתילפנידאט', 'מפת קשב וריכוז'),
('אטנט',              'Amphetamine',     '{amphetamine}',             '5-6 שעות',   'אמפטמינים',   'אמפטמינים',  'מפת קשב וריכוז'),
('אטנט XR',           'Amphetamine XR',  '{}',                        '12 שעות',    'אמפטמינים',   'אמפטמינים',  'מפת קשב וריכוז'),
('אמפטמין מיקס',      'Mixed amphetamine salts', '{}',                '12 שעות',    'אמפטמינים',   'אמפטמינים',  'מפת קשב וריכוז'),
('ליסדקס',            'Lisdexamfetamine', '{lisdexamfetamine}',       '12-13 שעות', 'אמפטמינים',   'אמפטמינים',  'מפת קשב וריכוז'),
('ליסדקס טבע',        'Lisdexamfetamine', '{}',                       '12-13 שעות', 'אמפטמינים',   'אמפטמינים',  'מפת קשב וריכוז'),
('ליסקסא אס.קיי',     'Lisdexamfetamine', '{}',                       '12-13 שעות', 'אמפטמינים',   'אמפטמינים',  'מפת קשב וריכוז'),
('אטומיק',            'Atomoxetine',     '{atomoxetine}',             '24 שעות',    'אטומוקסטין',  'לא ממריץ',   'מפת קשב וריכוז'),
('אינטוניב',          'Guanfacine ER',   '{intuniv}',                 '24 שעות',    'גואנפצין',    'אלפא2-אגוניסט', 'מפת קשב וריכוז'),
('ויואנס ללעיסה',     NULL, '{}', NULL, NULL, 'ניתנת להשגה רק ביבוא אישי (טופס 29 ג׳, בית מרקחת שור טבצ׳ניק)', 'מפת קשב וריכוז'),
('גואנצפין רגיל',     NULL, '{}', NULL, NULL, 'ניתנת להשגה רק ביבוא אישי (טופס 29 ג׳, בית מרקחת שור טבצ׳ניק)', 'מפת קשב וריכוז'),
('קוליבנט',           NULL, '{}', NULL, NULL, 'ניתנת להשגה רק ביבוא אישי (טופס 29 ג׳, בית מרקחת שור טבצ׳ניק)', 'מפת קשב וריכוז'),
('דייטרנה',           NULL, '{}', NULL, NULL, 'ניתנת להשגה רק ביבוא אישי (טופס 29 ג׳, בית מרקחת שור טבצ׳ניק)', 'מפת קשב וריכוז'),
('פוקלין רגיל',       NULL, '{}', NULL, NULL, 'ניתנת להשגה רק ביבוא אישי (טופס 29 ג׳, בית מרקחת שור טבצ׳ניק)', 'מפת קשב וריכוז'),
('קלונידין',          NULL, '{}', NULL, NULL, 'תרופות פחות נפוצות', 'מפת קשב וריכוז'),
('אדרונקס',           NULL, '{}', NULL, NULL, 'תרופות פחות נפוצות', 'מפת קשב וריכוז'),
('וולבטרין',          NULL, '{}', NULL, NULL, 'תרופות פחות נפוצות', 'מפת קשב וריכוז'),
('דיניבל',            NULL, '{}', NULL, NULL, 'תרופות שיש רק בארה״ב', 'מפת קשב וריכוז'),
('אייביו',            NULL, '{}', NULL, NULL, 'תרופות שיש רק בארה״ב', 'מפת קשב וריכוז'),
('אדזינס',            NULL, '{}', NULL, NULL, 'תרופות שיש רק בארה״ב', 'מפת קשב וריכוז'),
('פי אם ג׳ורניי',    'PM JORNAY', '{"pm jornay"}', NULL, NULL, 'תרופות שיש רק בארה״ב', 'מפת קשב וריכוז'),
('דסקרין',            NULL, '{}', NULL, NULL, 'תרופות שיש רק בארה״ב', 'מפת קשב וריכוז'),
('מיידס',             NULL, '{}', NULL, NULL, 'תרופות שיש רק בארה״ב', 'מפת קשב וריכוז')
on conflict (name_he) do update set
  name_en    = excluded.name_en,
  aliases    = excluded.aliases,
  hours      = excluded.hours,
  ingredient = excluded.ingredient,
  grp        = excluded.grp,
  source     = excluded.source
where public.med_catalog.is_custom = false;

-- ───────────────────────────── 7. זרע: רשימות בחירה ─────────────────
insert into public.med_options (kind, value, sort) values
('take_time', 'בוקר בבית', 1),
('take_time', 'לפני שחרית', 2),
('take_time', 'אחרי שחרית', 3),
('take_how', 'אצל הרב סורוצקין', 1),
('take_how', 'עצמאי במכינה', 2),
('take_how', 'עצמאי בבית', 3),
('take_how', 'בבית בנוכחות אחד ההורים', 4)
on conflict (kind, value) do nothing;
