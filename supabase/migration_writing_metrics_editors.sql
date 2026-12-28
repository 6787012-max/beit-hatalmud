-- migration_writing_metrics_editors.sql: עריכת מדדי הכתיבה גם למי שקיבל 'writetrack_metrics' ב-perms.
-- הוספה ועדכון בלבד. מחיקת מדד נשארת למנהל, כי היא מסתירה ערכים מדיווחים קודמים. אידמפוטנטי.
create or replace function public.can_edit_writing_metrics() returns boolean
  language sql stable security definer set search_path = public as
$$ select exists (select 1 from public.profiles p where p.id = auth.uid() and p.active
     and (p.role = 'מנהל' or 'writetrack_metrics' = any(coalesce(p.perms, '{}'::text[])))) $$;
revoke execute on function public.can_edit_writing_metrics() from anon, public;
grant execute on function public.can_edit_writing_metrics() to authenticated;
drop policy if exists wmet_editor_ins on public.writing_metrics;
create policy wmet_editor_ins on public.writing_metrics for insert to authenticated with check (public.can_edit_writing_metrics());
drop policy if exists wmet_editor_upd on public.writing_metrics;
create policy wmet_editor_upd on public.writing_metrics for update to authenticated
  using (public.can_edit_writing_metrics()) with check (public.can_edit_writing_metrics());
