-- migration_gemara_levels.sql — "צורת הדף" של מפת הסוגיה (gemara/): שלוש רמות נושא ← שלב ← מהלך.
-- להריץ אחרי migration_gemara.sql. אידמפוטנטי: אפשר להריץ שוב.
--
-- מה משתנה:
--   1. mode מקבל ערך חדש 'page' (צורת הדף). ברירת המחדל למשימות חדשות נשארת בצד הלקוח (GM.DEFAULT_MODE);
--      כאן רק מורחבת ההגבלה, וברירת המחדל בטבלה נעשית 'page'. סוגיות ישנות (simple / full) לא משתנות.
--   2. הפעלה (active=true) של סוגיית צורת הדף דורשת לפחות מהלך אחד בפתרון (answer.moves), במקום cuts/types/levels.
--      סוגיות ישנות נבדקות בדיוק כמו קודם, ותרגול חופשי נשאר כמו שהיה.
--
-- מה לא משתנה: RPC gm_get_task / gm_submit_attempt נשארים בדיוק כפי שהם (אותם שמות, אותן הרשאות).
-- הפתרון של צורת הדף נשמר ב-answer (JSON): { v:2, nushaot:[{start,title,shlavim:[{start,title}]}], moves:[{start,type}] }.

-- ===== 1. mode: גם 'page' =====
alter table public.gm_sugyot drop constraint if exists gm_sugyot_mode_check;
alter table public.gm_sugyot add constraint gm_sugyot_mode_check check (mode in ('page','simple','full'));
alter table public.gm_sugyot alter column mode set default 'page';

-- ===== 2. הפעלה: צורת הדף דורשת לפחות מהלך אחד (או תרגול חופשי, או הפתרון הישן) =====
alter table public.gm_sugyot drop constraint if exists gm_sugyot_active_complete;
alter table public.gm_sugyot add constraint gm_sugyot_active_complete check (
  not active or (
    task_code is not null
    and (
      coalesce((answer->'opts'->>'practice') = 'true', false)              -- תרגול חופשי: אין צורך בפתרון
      or (
        mode = 'page'
        and jsonb_typeof(answer->'moves') = 'array'
        and jsonb_array_length(answer->'moves') >= 1
      )
      or (                                                                  -- סוגיות ישנות: כמו קודם
        answer ? 'cuts' and answer ? 'types' and answer ? 'levels'
        and jsonb_typeof(answer->'types') = 'object' and answer->'types' <> '{}'::jsonb
      )
      or (                                                                  -- סדורה משנתו (סשן אחר, מסך sdura/): נשמר כמו שהוא בחי
        coalesce(answer->>'mode', '') = 'sdura'
        and jsonb_typeof(answer->'sugyot') = 'array' and jsonb_array_length(answer->'sugyot') > 0
      )
    )
  )
);
-- ⚠️ הטריגר gm_sugyot_sdura_guard (פונקציה gm_sdura_guard) נמצא במסד החי ולא נגעים בו כאן.
-- ההגדרה הזאת של gm_sugyot_active_complete נלקחה מהמסד החי (כולל הענף של sdura), לא מהגרסה הישנה בקובץ migration_gemara.sql.
