-- migration_writing_plan.sql: הרחבת מעקב הכתיבה (2026-12-29).
-- מדדי סדר המחברת, תוכנית אישית, יומן פעילות, הכתבה, מאגר פעילויות, תחרויות וחידות.
-- אידמפוטנטי. לפני ההרצה חייבות להיות: migration_writing_tracking, migration_writing_metrics_editors, migration_student_docs.
-- להריץ לפני פריסת הקוד. ביטול: rollback_writing_plan.sql.

begin;

do $$
begin
  if (select count(distinct p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.proname in ('can_read_student', 'is_staff', 'is_admin', 'can_edit_writing_metrics')) < 4 then
    raise exception 'migration_writing_plan: חסרה פונקציית הרשאה (can_read_student / is_staff / is_admin / can_edit_writing_metrics)';
  end if;
  if (select count(*) from pg_policies where schemaname = 'storage' and tablename = 'objects'
       and policyname in ('sdoc_obj_read', 'sdoc_obj_ins', 'sdoc_obj_del')) < 3 then
    raise exception 'migration_writing_plan: חסרות policies של storage.objects (sdoc_obj_*). הרץ קודם migration_student_docs.sql';
  end if;
end $$;

-- ===== 1. מדדים חדשים (רק אם אין מדד באותו שם) =====
insert into public.writing_metrics (name, kind, options, sort_order)
select v.name, 'single', v.options, coalesce((select max(sort_order) from public.writing_metrics), 0) + v.n
from (values
  ('קשקושים ושרבוטים', '[{"k": "good", "t": "בלי קשקושים", "tone": "good"}, {"k": "mid", "t": "מעט", "tone": "mid"}, {"k": "bad", "t": "הרבה", "tone": "bad"}]'::jsonb, 1),
  ('ניקיון הדפים', '[{"k": "good", "t": "נקיים", "tone": "good"}, {"k": "mid", "t": "מלוכלכים מעט", "tone": "mid"}, {"k": "bad", "t": "מלוכלכים מאוד", "tone": "bad"}]'::jsonb, 2),
  ('קיפול ושלמות הדפים', '[{"k": "good", "t": "שלמים וישרים", "tone": "good"}, {"k": "mid", "t": "מקופלים מעט", "tone": "mid"}, {"k": "bad", "t": "מקופלים או קרועים", "tone": "bad"}]'::jsonb, 3),
  ('שמירה על המחברת', '[{"k": "good", "t": "שמורה", "tone": "good"}, {"k": "mid", "t": "בלויה מעט", "tone": "mid"}, {"k": "bad", "t": "לא שמורה", "tone": "bad"}]'::jsonb, 4)
) v(name, options, n)
where not exists (select 1 from public.writing_metrics m where btrim(m.name) = v.name);

commit;
