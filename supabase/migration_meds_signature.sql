-- migration_meds_signature.sql — חתימה במייל הכדורים: שם וטלפון (12/2026)
-- השם והטלפון ניתנים לעריכה בלשונית הכדורים (ליד כתובת הבדיקה). הגשר קורא אותם עם service key.
-- ברירת מחדל: הרב אריה לייב קליין, והטלפון מטבלת הצוות (שורה אחת בלבד). אידמפוטנטי.

alter table public.med_mail_settings add column if not exists signature_name text not null default '';
alter table public.med_mail_settings add column if not exists signature_phone text not null default '';

update public.med_mail_settings
   set signature_name = 'הרב אריה לייב קליין'
 where id = 1 and signature_name = '';

update public.med_mail_settings s
   set signature_phone = coalesce((select st.phone from public.staff st
                                    where st.id = 7 and st.last_name = 'קליין' and st.first_name = 'אריה לייב'), '')
 where s.id = 1 and s.signature_phone = '';
