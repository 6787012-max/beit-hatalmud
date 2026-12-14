-- migration_meds_replies.sql — תגובות הורים למייל הכדורים + מענה באותו שרשור (12/2026)
--
-- מה נוסף:
--   1. med_parent_mail_log — gmail_thread_ids / gmail_msg_ids (מזהי שרשור להורה לכל נמען),
--      reply_to_log_id (מענה שנשלח מהלשונית שייך למייל המקורי).
--   2. med_parent_replies  — תגובות נכנסות מההורים (נמשכות מהשרשור ע"י הגשר, service key).
--   3. med_reply_mark_read(p_id) — סימון "נקרא" (RPC, בלי הרשאת update ישירה).
--
-- הרשאות: הקריאה = can_manage_meds(). anon חסום לגמרי. הכתיבה נעשית מהגשר בלבד.
-- אידמפוטנטי — בטוח להריץ שוב.

-- ───────────── 1. יומן: מזהי שרשור ומענים ─────────────
alter table public.med_parent_mail_log add column if not exists gmail_thread_ids text[] not null default '{}';
alter table public.med_parent_mail_log add column if not exists gmail_msg_ids text[] not null default '{}';
alter table public.med_parent_mail_log add column if not exists reply_to_log_id bigint
  references public.med_parent_mail_log(id) on delete cascade;
create index if not exists med_parent_mail_log_reply_idx on public.med_parent_mail_log(reply_to_log_id);

-- ───────────── 2. תגובות נכנסות מההורים ─────────────
create table if not exists public.med_parent_replies (
  id              bigint generated always as identity primary key,
  log_id          bigint not null references public.med_parent_mail_log(id) on delete cascade,
  student_id      bigint not null references public.students(id) on delete cascade,
  gmail_thread_id text not null,
  gmail_msg_id    text not null unique,
  from_email      text not null default '',
  from_name       text not null default '',
  received_at     timestamptz not null,
  body_text       text not null default '' check (char_length(body_text) <= 4000),
  is_read         boolean not null default false,
  read_by         uuid,
  read_at         timestamptz,
  created_at      timestamptz not null default now()
);
create index if not exists med_parent_replies_log_idx on public.med_parent_replies(log_id, received_at);
create index if not exists med_parent_replies_student_idx on public.med_parent_replies(student_id, received_at desc);
create index if not exists med_parent_replies_unread_idx on public.med_parent_replies(is_read) where is_read = false;

alter table public.med_parent_replies enable row level security;
revoke all on public.med_parent_replies from anon, authenticated;
grant select on public.med_parent_replies to authenticated;

drop policy if exists med_parent_replies_select on public.med_parent_replies;
create policy med_parent_replies_select on public.med_parent_replies
  for select to authenticated
  using (public.can_manage_meds());

-- ───────────── 3. סימון "נקרא" ─────────────
create or replace function public.med_reply_mark_read(p_id bigint)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.can_manage_meds() then
    raise exception 'אין הרשאה';
  end if;
  update public.med_parent_replies
     set is_read = true, read_by = auth.uid(), read_at = now()
   where id = p_id and is_read = false;
  return true;
end;
$$;

revoke all on function public.med_reply_mark_read(bigint) from public, anon;
grant execute on function public.med_reply_mark_read(bigint) to authenticated;
