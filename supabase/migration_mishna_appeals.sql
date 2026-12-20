-- migration_mishna_appeals.sql — ערעור תלמיד ("אמרתי נכון") ואישור רב למשנה בעל פה.
-- הורץ במסד ב-20/12/2026 (הגרסה הזו, אחרי בדיקת אבטחה). נוסח קודם: mishna/PENDING-DB-appeals.sql (הוסר).
-- בלי שינוי טבלאות או סכמה. שתי פונקציות חדשות בלבד.
--
-- בדיקת האבטחה שנעשתה לפני ההרצה:
--   * שתיהן security definer עם search_path = public.
--   * mt_add_appeal: תלמיד בלי חשבון, רק עם כרטיס תקף (hash של הכרטיס חייב להתאים), רק על הגשה שהסתיימה,
--     עד 30 ערעורים להגשה, הערה עד 200 תווים, אינדקס בטווח. לא משנה ציון ולא מילים.
--   * mt_set_approvals: רק משתמש צוות פעיל (my_role() לא null). מגבלות: שהגשה תהיה done, אישורים = מערך מספרים עד 500.
--     תוקן לפני ההרצה: הפאצ' מסונן לרשימה לבנה של 6 שדות ציון/תצוגה בלבד, כך שאי אפשר לדרוס דרכו
--     words / timing / transcript / analysis / appeals / engine וכו'.
--   * הרשאות: mt_add_appeal ל-anon ול-authenticated; mt_set_approvals רק ל-authenticated (לא ל-anon).
--   * ידוע ולא נסגר: כל צוות פעיל (כל תפקיד) יכול לאשר מילים בהגשה של אחר. זה לפי ההחלטה ("תפקיד צוות").

-- ===== 1. ערעור תלמיד (אנונימי, דרך הכרטיס) =====
create or replace function public.mt_add_appeal(p_ticket text, p_index int, p_note text) returns jsonb
  language plpgsql security definer set search_path = public as
$$
declare
  v_n int;
begin
  if p_ticket is null or p_ticket !~ '^[0-9a-f]{64}$' then raise exception 'mt_bad_input'; end if;
  if p_index is null or p_index < 0 or p_index > 10000 then raise exception 'mt_bad_input'; end if;

  -- רק הגשה שהסתיימה (status = done) אפשר לערער עליה, ורק עד 30 ערעורים להגשה
  select coalesce(jsonb_array_length(result->'appeals'), 0) into v_n
    from public.mt_attempts
   where ticket_hash = encode(sha256(convert_to(p_ticket, 'utf8')), 'hex')
     and status = 'done' and result is not null;
  if not found then raise exception 'mt_ticket_invalid'; end if;
  if v_n >= 30 then raise exception 'mt_bad_input'; end if;

  update public.mt_attempts
     set result = jsonb_set(result, '{appeals}',
           coalesce(result->'appeals', '[]'::jsonb) ||
           jsonb_build_array(jsonb_build_object('i', p_index, 'at', now(), 'note', left(coalesce(p_note, ''), 200))))
   where ticket_hash = encode(sha256(convert_to(p_ticket, 'utf8')), 'hex');
  return jsonb_build_object('ok', true);
end
$$;

-- ===== 2. אישור רב (צוות בלבד) =====
create or replace function public.mt_set_approvals(p_attempt uuid, p_approved jsonb, p_patch jsonb) returns jsonb
  language plpgsql security definer set search_path = public as
$$
begin
  if public.my_role() is null then raise exception 'mt_forbidden'; end if;
  if p_approved is null or jsonb_typeof(p_approved) <> 'array' or jsonb_array_length(p_approved) > 500 then
    raise exception 'mt_bad_input';
  end if;
  if exists (select 1 from jsonb_array_elements(p_approved) e where jsonb_typeof(e) <> 'number') then
    raise exception 'mt_bad_input';
  end if;
  if p_patch is null or jsonb_typeof(p_patch) <> 'object' then raise exception 'mt_bad_input'; end if;
  -- רשימה לבנה: רק השדות שהלקוח מחשב מחדש (mishna-teacher.js). כל השאר מתעלם.
  update public.mt_attempts
     set result = (result || coalesce((
                    select jsonb_object_agg(e.k, e.v)
                      from jsonb_each(p_patch) as e(k, v)
                     where e.k in ('overall', 'textScore', 'paceScore', 'volumeScore', 'stats', 'display')
                  ), '{}'::jsonb))
                  || jsonb_build_object('approvals', p_approved)
   where id = p_attempt and status = 'done' and result is not null;
  if not found then raise exception 'mt_not_found'; end if;
  return jsonb_build_object('ok', true);
end
$$;

-- הרשאות: תלמיד (anon) קורא לערעור דרך הכרטיס. אישור רב רק לצוות מחובר.
revoke all on function public.mt_add_appeal(text, int, text) from public;
grant execute on function public.mt_add_appeal(text, int, text) to anon, authenticated;
revoke all on function public.mt_set_approvals(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.mt_set_approvals(uuid, jsonb, jsonb) to authenticated;
