-- migration_wkv_sheets.sql — דפי עבודה "וקשרתם וכתבתם" (סוגיות גמרא) לכל משתמש בנפרד.
-- RLS: כל משתמש רואה ומשנה רק את הדפים שלו (owner = auth.uid()). בלי הרשאה ל-anon.
-- הוחל בפרויקט בית התלמוד דרך Management API; אחרי ההחלה נבדק RLS ומדיניות (ראו דוח הפריסה).

create table if not exists public.wkv_sheets (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text,
  data jsonb not null,
  updated_at timestamptz default now()
);

alter table public.wkv_sheets enable row level security;

revoke all on public.wkv_sheets from anon;
revoke all on public.wkv_sheets from public;
grant select, insert, update, delete on public.wkv_sheets to authenticated;
revoke truncate, references, trigger on public.wkv_sheets from authenticated;

drop policy if exists wkv_sheets_select on public.wkv_sheets;
drop policy if exists wkv_sheets_insert on public.wkv_sheets;
drop policy if exists wkv_sheets_update on public.wkv_sheets;
drop policy if exists wkv_sheets_delete on public.wkv_sheets;

create policy wkv_sheets_select on public.wkv_sheets
  for select to authenticated using (owner = auth.uid());
create policy wkv_sheets_insert on public.wkv_sheets
  for insert to authenticated with check (owner = auth.uid());
create policy wkv_sheets_update on public.wkv_sheets
  for update to authenticated using (owner = auth.uid()) with check (owner = auth.uid());
create policy wkv_sheets_delete on public.wkv_sheets
  for delete to authenticated using (owner = auth.uid());
