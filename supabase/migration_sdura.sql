-- migration_sdura.sql — "סדורה משנתו" (sdura/) על אותן טבלאות של מפת הסוגיה (gm_sugyot / gm_attempts).
-- משימה של סדורה משנתו מזוהה לפי answer.mode = 'sdura'. העמודה mode נשארת 'simple'.
-- מבנה answer (ראה sdura/sd.js):
--   { mode:'sdura', level2:'נושא'|'קטע', heading, steps:{sugyot,topics,speakers},
--     amudim:[{w,daf,amud}], sugyot:[{w,name,topics:[{w,desc}]}], speakers:[[from,to],...],
--     opts:{practice} }
-- הקובץ אידמפוטנטי. משנה רק את מה שנוגע ל-mode='sdura'; הכללים של מפת הסוגיה נשארים כמו שהיו.

-- 1. הפעלה: סוגיית סדורה משנתו פעילה צריכה קוד משימה ולפחות סוגיא אחת בפתרון (או מצב תרגול).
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
      or (                                                           -- סדורה משנתו
        coalesce(answer->>'mode', '') = 'sdura'
        and jsonb_typeof(answer->'sugyot') = 'array'
        and jsonb_array_length(answer->'sugyot') > 0
      )
    )
  )
);

-- 2. הגנה: עורך מפת הסוגיה (gemara/) מציג את כל השורות של gm_sugyot. אם רב יפתח שם משימה של
--    סדורה משנתו וישמור, הפתרון יידרס במבנה אחר. הטריגר דוחה שמירה שמוחקת את answer.mode='sdura'.
create or replace function public.gm_sdura_guard() returns trigger
  language plpgsql set search_path = public as
$$
begin
  if coalesce(old.answer->>'mode', '') = 'sdura'
     and coalesce(new.answer->>'mode', '') <> 'sdura' then
    raise exception 'sdura_wrong_editor' using hint = 'משימה של סדורה משנתו נערכת רק במסך sdura/teacher.html';
  end if;
  return new;
end
$$;
revoke all on function public.gm_sdura_guard() from public;
drop trigger if exists gm_sugyot_sdura_guard on public.gm_sugyot;
create trigger gm_sugyot_sdura_guard before update on public.gm_sugyot
  for each row execute function public.gm_sdura_guard();
