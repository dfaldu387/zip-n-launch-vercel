-- Grounds requests from customers + Robert's repair steps (Robert video 2026-12-11, P1).
--
-- 1. A customer can report a grounds problem from the Event page (move-in to move-out only,
--    and only when the office has switched "Grounds requests" on).
-- 2. The repair path becomes:  new -> acknowledged ("Received") -> out_for_repair -> done ("Repaired")
--    and "further_repairs" (the red line) can be set from out_for_repair or done.
-- 3. Every status change is time-stamped into a history list.
--
-- The public form never writes the table directly: it calls submit_grounds_request(), which
-- checks the switch and the dates and only fills the customer fields. Everything private
-- (name, email, phone, details) stays out of get_public_maintenance_notices().
--
-- Needs 20261120160000_maintenance_requests.sql. Safe to run twice.

alter table public.maintenance_requests
  add column if not exists source           text        not null default 'office',
  add column if not exists requester_email  text        not null default '',
  add column if not exists requester_phone  text        not null default '',
  add column if not exists barn_name        text        not null default '',
  add column if not exists stall_number     text        not null default '',
  add column if not exists out_for_repair_at timestamptz,
  add column if not exists further_at       timestamptz,
  add column if not exists history          jsonb       not null default '[]'::jsonb,
  add column if not exists received_emailed_at timestamptz;

alter table public.maintenance_requests drop constraint if exists maintenance_requests_source_check;
alter table public.maintenance_requests
  add constraint maintenance_requests_source_check check (source in ('office', 'customer'));

alter table public.maintenance_requests drop constraint if exists maintenance_requests_status_check;
alter table public.maintenance_requests
  add constraint maintenance_requests_status_check
  check (status in ('new', 'acknowledged', 'out_for_repair', 'done', 'further_repairs', 'cancelled'));

-- ── Time-stamped history ─────────────────────────────────────────────────────
-- One entry per status change: {status, at}. A new row starts with its first entry.
create or replace function public.maintenance_requests_history()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'INSERT' then
    new.history := jsonb_build_array(jsonb_build_object('status', new.status, 'at', now()));
  elsif new.status is distinct from old.status then
    new.history := coalesce(old.history, '[]'::jsonb)
                   || jsonb_build_array(jsonb_build_object('status', new.status, 'at', now()));
  end if;
  return new;
end;
$$;

drop trigger if exists maintenance_requests_history on public.maintenance_requests;
create trigger maintenance_requests_history
  before insert or update on public.maintenance_requests
  for each row execute function public.maintenance_requests_history();

-- ── What the public Event page may see ───────────────────────────────────────
create or replace function public.get_public_maintenance_notices(p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select case when p_id is null then '[]'::jsonb else coalesce((
    select jsonb_agg(jsonb_build_object(
             'id',        r.id,
             'title',     r.title,
             'location',  r.location,
             'status',    r.status,
             'updatedAt', r.updated_at
           ) order by r.created_at desc)
      from (
        select * from public.maintenance_requests
         where show_id = p_id and is_public and status <> 'cancelled'
         order by created_at desc
         limit 50
      ) r
  ), '[]'::jsonb) end;
$$;

revoke all on function public.get_public_maintenance_notices(uuid) from public;
grant execute on function public.get_public_maintenance_notices(uuid) to anon, authenticated;

-- ── Is the customer form open right now? ─────────────────────────────────────
-- Open only when the office switched it on (publicPage.groundsRequestsEnabled) and today is
-- inside the move-in to move-out dates. One day of slack each side so a time zone never
-- shuts the form on the last evening.
create or replace function public.grounds_requests_open(p_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select (pd->'publicPage'->>'groundsRequestsEnabled') = 'true'
       and coalesce(pd->'stallingService'->>'moveInDate', '')  ~ '^\d{4}-\d{2}-\d{2}$'
       and coalesce(pd->'stallingService'->>'moveOutDate', '') ~ '^\d{4}-\d{2}-\d{2}$'
       and (now() at time zone 'utc')::date >= (pd->'stallingService'->>'moveInDate')::date  - 1
       and (now() at time zone 'utc')::date <= (pd->'stallingService'->>'moveOutDate')::date + 1
      from (select project_data as pd from public.projects where id = p_id) s
  ), false);
$$;

revoke all on function public.grounds_requests_open(uuid) from public;
grant execute on function public.grounds_requests_open(uuid) to anon, authenticated;

-- ── The customer form ────────────────────────────────────────────────────────
create or replace function public.submit_grounds_request(
  p_show_id uuid,
  p_title   text,
  p_details text,
  p_barn    text,
  p_stall   text,
  p_name    text,
  p_email   text,
  p_phone   text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_title text := left(btrim(coalesce(p_title, '')), 160);
  v_email text := lower(left(btrim(coalesce(p_email, '')), 120));
  v_name  text := left(btrim(coalesce(p_name, '')), 120);
begin
  if v_title = '' then
    raise exception 'Please describe the problem' using errcode = '22023';
  end if;
  if v_name = '' or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Please enter your name and a valid email' using errcode = '22023';
  end if;
  if not public.grounds_requests_open(p_show_id) then
    raise exception 'Grounds requests are not open for this show right now' using errcode = '42501';
  end if;
  -- Light spam guard: five requests per email per hour.
  if (select count(*) from public.maintenance_requests
       where show_id = p_show_id and requester_email = v_email
         and created_at > now() - interval '1 hour') >= 5 then
    raise exception 'Too many requests, please try again later' using errcode = '54000';
  end if;

  insert into public.maintenance_requests
    (show_id, title, location, details, reported_by, contact, requester_email, requester_phone,
     barn_name, stall_number, source, priority, status, is_public)
  values
    (p_show_id, v_title,
     left(btrim(concat_ws(' ', nullif(btrim(coalesce(p_barn, '')), ''),
                               case when btrim(coalesce(p_stall, '')) <> '' then 'Stall ' || btrim(p_stall) end)), 120),
     left(btrim(coalesce(p_details, '')), 2000),
     v_name, left(v_email, 120), v_email, left(btrim(coalesce(p_phone, '')), 40),
     left(btrim(coalesce(p_barn, '')), 80), left(btrim(coalesce(p_stall, '')), 20),
     'customer', 'normal', 'new', false)
  returning id into v_id;

  return v_id;
end;
$$;

revoke all on function public.submit_grounds_request(uuid, text, text, text, text, text, text, text) from public;
grant execute on function public.submit_grounds_request(uuid, text, text, text, text, text, text, text) to anon, authenticated;
