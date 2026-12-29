-- ביטול migration_vehareinu_demo.sql. לא מורץ.
-- מוחק את המדיניות בלבד. הדלי נמחק רק אם הוא ריק (אחרת השאירו אותו ובדקו ידנית).
drop policy if exists vh_demo_read on storage.objects;
delete from storage.buckets where id = 'vehareinu-demo'
  and not exists (select 1 from storage.objects where bucket_id = 'vehareinu-demo');
