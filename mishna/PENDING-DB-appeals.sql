-- PENDING-DB-appeals.sql — טרם הורץ! לא להריץ בלי בדיקה ואישור.
-- נדרש לשני דברים בלבד, בלי לשנות טבלאות או סכמה:
--   1. mt_add_appeal: תלמיד (בלי חשבון, בכרטיס) מסמן "אמרתי נכון" על מילה. נשמר כערעור בלבד, לא משנה ציון.
--   2. mt_set_approvals: הרב מאשר מילה כנכונה. הציון החדש מחושב בלקוח ונשמר בתוצאה, כדי שרשימת התלמידים תתעדכן.
-- בלי שני אלה, המסך עובד, אבל הכפתורים מציגים "האפשרות עדיין לא פעילה בשרת".
-- הרצה: דרך Management API כמו שאר המיגרציות של המשנה, אחרי בדיקה.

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
  -- רק השדות שהלקוח מחשב מחדש מותרים בעדכון (לא את ההגשה, לא את הזמנים ולא את האודיו)
  if p_patch is null or jsonb_typeof(p_patch) <> 'object' then raise exception 'mt_bad_input'; end if;
  update public.mt_attempts
     set result = (result || (p_patch - 'appeals' - 'words' - 'timing' - 'transcript' - 'analysis'))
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
