-- ביטול migration_writing_plan.sql. לא מוחק נתונים: אם יש רשומות בטבלאות החדשות, נעצר בלי לשנות כלום.
-- ארבעת המדדים החדשים נשארים, כי דיווחים עשויים להשתמש בהם (אפשר להסיר "פעיל" במסך "מדדים").
-- גם פעילויות שנוספו ידנית למאגר נחשבות נתונים.
begin;

do $$
declare t text; has_rows boolean;
begin
  foreach t in array array['writing_contest_entries', 'writing_contests', 'writing_scans', 'writing_dictations', 'writing_texts', 'writing_tasks', 'writing_plans'] loop
    if to_regclass('public.' || t) is not null then
      execute format('select exists (select 1 from public.%I)', t) into has_rows;
      if has_rows then raise exception 'rollback_writing_plan: בטבלה % יש נתונים. שום דבר לא בוטל.', t; end if;
    end if;
  end loop;
  -- במאגר: הפעילויות הזרועות (created_by ריק) אינן נחשבות נתונים
  if to_regclass('public.writing_activities') is not null then
    if exists (select 1 from public.writing_activities where created_by is not null) then
      raise exception 'rollback_writing_plan: במאגר יש פעילויות שנוספו ידנית. שום דבר לא בוטל.';
    end if;
  end if;
end $$;

drop table if exists public.writing_contest_entries;
drop table if exists public.writing_contests;
drop table if exists public.writing_scans;
drop table if exists public.writing_dictations;
drop table if exists public.writing_texts;
drop table if exists public.writing_tasks;
drop table if exists public.writing_plans;
drop table if exists public.writing_activities;
drop function if exists public.writing_tasks_guard();
drop function if exists public.writing_keep_owner();

commit;
