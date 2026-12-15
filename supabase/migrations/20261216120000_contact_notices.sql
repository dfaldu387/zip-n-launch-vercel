-- Remembers which "new order / new request" notices were already emailed to show contacts,
-- so the same notice can never be sent twice (even if the browser calls the function again).
-- Only the edge function (service role) reads or writes it; there are no public policies.
-- Safe to run twice.

create table if not exists public.contact_notices_sent (
  notice_key text primary key,          -- 'supply:<bookingId>' or 'grounds:<requestId>'
  sent_at    timestamptz not null default now()
);

alter table public.contact_notices_sent enable row level security;
revoke all on public.contact_notices_sent from anon, authenticated;
