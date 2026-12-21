-- כתובת שירות התמלול של "משנה בעל פה" (מנהרת cloudflared בשרת הגרמני). שורה אחת בלבד.
-- נכתבת ונקראת רק על ידי הפונקציה mishna-eval (service_role). אין מדיניות ואין הרשאה ל-anon / authenticated.
create table if not exists public.mt_asr_endpoint (
  id int primary key check (id = 1),
  url text not null check (url ~ '^https://[a-z0-9-]+\.trycloudflare\.com$'),
  updated_at timestamptz not null default now()
);
alter table public.mt_asr_endpoint enable row level security;
revoke all on public.mt_asr_endpoint from public, anon, authenticated;
grant select, insert, update on public.mt_asr_endpoint to service_role;
