-- migration_writing_spelling.sql: עוד דוגמאות לשגיאות איות (29/12/2026, בקשת הרב יודלוב). הוספה בלבד, בטוח להרצה חוזרת.
update public.writing_metrics set options = options || '[{"k":"s7","t":"ס / צ"},{"k":"s8","t":"ז / ס"},{"k":"s9","t":"ד / ט"},{"k":"s10","t":"ב / פ"},{"k":"s11","t":"ג / ק"}]'::jsonb
 where name = 'שגיאות איות: אותיות שנשמעות דומה' and not options @> '[{"k":"s7"}]'::jsonb;
insert into public.writing_metrics (name, kind, options, sort_order)
select 'שגיאות איות: סוגים נוספים', 'multi', '[{"k":"t1","t":"השמטת אות"},{"k":"t2","t":"תוספת אות מיותרת"},{"k":"t3","t":"היפוך סדר האותיות"},{"k":"t4","t":"ו / י חסרה או מיותרת"},{"k":"t5","t":"אות סופית באמצע או להפך"},{"k":"t6","t":"חיבור שתי מילים"},{"k":"t7","t":"פיצול מילה"},{"k":"t8","t":"השמטת מילה"}]'::jsonb, 6
 where not exists (select 1 from public.writing_metrics where name = 'שגיאות איות: סוגים נוספים');
select id, name, jsonb_array_length(options) as n, active from public.writing_metrics where name like 'שגיאות איות%' order by id;
