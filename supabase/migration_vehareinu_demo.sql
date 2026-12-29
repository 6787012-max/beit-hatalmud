-- הדגמה "והראנו בבנינו": דלי פרטי, הגבלות קובץ, ומדיניות קריאה לשני מספרי משתמש.
-- ⚠️ לא מורץ. המספרים: מנהל המכינה (יוסף) efb7ba7d-3f92-4c36-957a-e3b18ad6882a, הרב וינברג 32f84274-a2e7-4929-b9f2-cd9c9258b2cc.
-- הרב וינברג (צבי וינברג): 32f84274-a2e7-4929-b9f2-cd9c9258b2cc
-- הביטול המלא: supabase/rollback_vehareinu_demo.sql

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('vehareinu-demo', 'vehareinu-demo', false, 52428800, array['text/html', 'image/jpeg', 'video/mp4'])
on conflict (id) do update
  set public = false,
      file_size_limit = 52428800,
      allowed_mime_types = array['text/html', 'image/jpeg', 'video/mp4'];

drop policy if exists vh_demo_read on storage.objects;
create policy vh_demo_read on storage.objects
  for select to authenticated
  using (
    bucket_id = 'vehareinu-demo'
    and auth.uid() in ('32f84274-a2e7-4929-b9f2-cd9c9258b2cc'::uuid, 'efb7ba7d-3f92-4c36-957a-e3b18ad6882a'::uuid)
    and exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.active
    )
  );
