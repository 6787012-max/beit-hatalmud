-- migration_wkv_access.sql — גישה לדפי העבודה "וקשרתם וכתבתם" למשתמש מוגבל (הרב), בלי לפתוח את שאר המערכת.
--
-- הרקע: is_staff() מחזיר אמת לכל פרופיל active=true בכל תפקיד, ומדיניות טבלאות התלמידים נשענת עליו.
-- לכן משתמש שמקבל גישה לוורד לא יקבל active=true. במקום זה הגישה לדפים נקבעת לפי perms בלבד.
--
-- המודל:
--   (א) wkv_sheets: כל פעולה רק על שורה של הבעלים (owner = auth.uid()), ורק אם למשתמש יש
--       'wkv' ב-perms, או שהוא מנהל. הפרופיל לא חייב להיות פעיל.
--   (ב) מנהל רואה את כל הדפים (לתמיכה).
--   (ג) הגבלת גודל data (פחות מ-2MB).
--
-- אידמפוטנטי. לא נוגע ב-is_staff() ולא במדיניות של טבלאות אחרות.

create or replace function public.wkv_allowed() returns boolean
  language sql stable security definer set search_path = public as
$$ select exists (
     select 1 from public.profiles p
      where p.id = auth.uid()
        and (p.role = 'מנהל' or 'wkv' = any(coalesce(p.perms, '{}'::text[])))
   ) $$;

revoke execute on function public.wkv_allowed() from anon, public;
grant execute on function public.wkv_allowed() to authenticated;

drop policy if exists wkv_sheets_select on public.wkv_sheets;
drop policy if exists wkv_sheets_insert on public.wkv_sheets;
drop policy if exists wkv_sheets_update on public.wkv_sheets;
drop policy if exists wkv_sheets_delete on public.wkv_sheets;
drop policy if exists wkv_sheets_admin_read on public.wkv_sheets;

create policy wkv_sheets_select on public.wkv_sheets
  for select to authenticated using (owner = auth.uid() and public.wkv_allowed());

create policy wkv_sheets_admin_read on public.wkv_sheets
  for select to authenticated using (public.is_admin());

create policy wkv_sheets_insert on public.wkv_sheets
  for insert to authenticated with check (owner = auth.uid() and public.wkv_allowed() and pg_column_size(data) < 2000000);

create policy wkv_sheets_update on public.wkv_sheets
  for update to authenticated
  using (owner = auth.uid() and public.wkv_allowed())
  with check (owner = auth.uid() and public.wkv_allowed() and pg_column_size(data) < 2000000);

create policy wkv_sheets_delete on public.wkv_sheets
  for delete to authenticated using (owner = auth.uid() and public.wkv_allowed());
