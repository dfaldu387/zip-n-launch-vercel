-- Grounds one-tap page for staff + notes + photos (Robert video 2026-12-11, Phase 3).
--
-- A grounds contact (Notification Settings) opens a private link, no password:
--     /notify/<token>   token = base64url(showId : contactId : secret)
-- The secret lives in project_data.notificationSecrets[contactId]; the contact must be a
-- "grounds" contact in project_data.notificationContacts. Every function below checks both.
--
-- What staff can do: see the show's open grounds requests (never the customer's email, phone
-- or name), tap Received / Out for repair / Repaired / Further repairs necessary, add a note
-- and add photos. Everything is time-stamped.
--
-- Customers can add photos to their own request right after sending it (15 minutes).
-- Photos live in a PRIVATE bucket; only signed-in office staff can read them.
--
-- Needs 20261212120000_grounds_requests_customer.sql. Safe to run twice.

alter table public.maintenance_requests
  add column if not exists notes  jsonb not null default '[]'::jsonb,   -- [{at, by, text, source}]
  add column if not exists photos jsonb not null default '[]'::jsonb;   -- [{file, at, by, source}]

-- ── Is this link valid for a grounds contact? Returns the contact's name, or null. ──
create or replace function public.notify_grounds_contact(p_show_id uuid, p_contact_id text, p_secret text)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select c->>'name'
    from public.projects p,
         jsonb_array_elements(coalesce(p.project_data->'notificationContacts', '[]'::jsonb)) c
   where p.id = p_show_id
     and c->>'id' = p_contact_id
     and c->>'kind' = 'grounds'
     and coalesce(p.project_data->'notificationSecrets'->>p_contact_id, '') <> ''
     and p.project_data->'notificationSecrets'->>p_contact_id = p_secret
   limit 1;
$$;

revoke all on function public.notify_grounds_contact(uuid, text, text) from public;
grant execute on function public.notify_grounds_contact(uuid, text, text) to anon, authenticated;

-- ── The list the grounds contact sees ───────────────────────────────────────────────
create or replace function public.get_notify_grounds(p_show_id uuid, p_contact_id text, p_secret text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_name text := public.notify_grounds_contact(p_show_id, p_contact_id, p_secret);
begin
  if v_name is null then
    raise exception 'This link is not valid' using errcode = '22023';
  end if;
  return jsonb_build_object(
    'contactName', v_name,
    'showName', (select project_name from public.projects where id = p_show_id),
    'requests', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', r.id, 'title', r.title, 'location', r.location, 'details', r.details,
               'priority', r.priority, 'status', r.status,
               'createdAt', r.created_at, 'acknowledgedAt', r.acknowledged_at,
               'outForRepairAt', r.out_for_repair_at, 'doneAt', r.done_at, 'furtherAt', r.further_at,
               'notes', r.notes, 'photoCount', jsonb_array_length(r.photos)
             ) order by r.created_at desc)
        from (
          select * from public.maintenance_requests
           where show_id = p_show_id and status <> 'cancelled'
           order by created_at desc
           limit 100
        ) r
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.get_notify_grounds(uuid, text, text) from public;
grant execute on function public.get_notify_grounds(uuid, text, text) to anon, authenticated;

-- ── One tap: change the status ──────────────────────────────────────────────────────
-- Allowed steps: new -> acknowledged -> out_for_repair -> done;
-- further_repairs from out_for_repair or done; further_repairs -> out_for_repair.
-- Tapping the same status again changes nothing (a double tap is safe).
create or replace function public.set_notify_grounds_status(
  p_show_id uuid, p_contact_id text, p_secret text,
  p_request_id uuid, p_to text, p_note text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text := public.notify_grounds_contact(p_show_id, p_contact_id, p_secret);
  r public.maintenance_requests%rowtype;
  v_note text := left(btrim(coalesce(p_note, '')), 500);
  v_now timestamptz := now();
begin
  if v_name is null then
    raise exception 'This link is not valid' using errcode = '22023';
  end if;
  select * into r from public.maintenance_requests
   where id = p_request_id and show_id = p_show_id for update;
  if not found then
    raise exception 'Request not found' using errcode = '22023';
  end if;
  if r.status = p_to then
    return jsonb_build_object('status', r.status, 'changed', false);
  end if;
  if not (
       (p_to = 'acknowledged'    and r.status = 'new')
    or (p_to = 'out_for_repair'  and r.status in ('acknowledged', 'further_repairs'))
    or (p_to = 'done'            and r.status = 'out_for_repair')
    or (p_to = 'further_repairs' and r.status in ('out_for_repair', 'done'))
  ) then
    raise exception 'That step is not available for this request' using errcode = '22023';
  end if;

  update public.maintenance_requests set
    status = p_to,
    acknowledged_at   = case when p_to = 'acknowledged'    then v_now else acknowledged_at end,
    out_for_repair_at = case when p_to = 'out_for_repair'  then v_now else out_for_repair_at end,
    done_at           = case when p_to = 'done' then v_now when p_to = 'further_repairs' then null else done_at end,
    further_at        = case when p_to = 'further_repairs' then v_now else further_at end,
    notes = case when v_note <> ''
                 then notes || jsonb_build_array(jsonb_build_object('at', v_now, 'by', v_name, 'text', v_note, 'source', 'staff'))
                 else notes end
   where id = r.id;

  return jsonb_build_object('status', p_to, 'changed', true);
end;
$$;

revoke all on function public.set_notify_grounds_status(uuid, text, text, uuid, text, text) from public;
grant execute on function public.set_notify_grounds_status(uuid, text, text, uuid, text, text) to anon, authenticated;

-- ── A note on its own ───────────────────────────────────────────────────────────────
create or replace function public.add_notify_grounds_note(
  p_show_id uuid, p_contact_id text, p_secret text, p_request_id uuid, p_text text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text := public.notify_grounds_contact(p_show_id, p_contact_id, p_secret);
  v_text text := left(btrim(coalesce(p_text, '')), 500);
  v_notes jsonb;
begin
  if v_name is null then
    raise exception 'This link is not valid' using errcode = '22023';
  end if;
  if v_text = '' then
    raise exception 'Write a note first' using errcode = '22023';
  end if;
  update public.maintenance_requests
     set notes = notes || jsonb_build_array(jsonb_build_object('at', now(), 'by', v_name, 'text', v_text, 'source', 'staff'))
   where id = p_request_id and show_id = p_show_id
   returning notes into v_notes;
  if v_notes is null then
    raise exception 'Request not found' using errcode = '22023';
  end if;
  return jsonb_build_object('notes', v_notes);
end;
$$;

revoke all on function public.add_notify_grounds_note(uuid, text, text, uuid, text) from public;
grant execute on function public.add_notify_grounds_note(uuid, text, text, uuid, text) to anon, authenticated;

-- ── Photos ──────────────────────────────────────────────────────────────────────────
-- Private bucket. Path:  grounds-photos / {showId} / {requestId} / {credential} / {file}
-- credential = the staff contact's secret, or the word "customer" (only for a customer's
-- own request, within 15 minutes of sending it).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('grounds-photos', 'grounds-photos', false, 5242880,
        array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
   set public = false,
       file_size_limit = excluded.file_size_limit,
       allowed_mime_types = excluded.allowed_mime_types;

-- Who is behind this credential? Returns 'staff:<name>', 'customer', or null.
create or replace function public.grounds_photo_credential(p_show_id uuid, p_request_id uuid, p_credential text)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_row public.maintenance_requests%rowtype;
  v_by text;
begin
  select * into v_row from public.maintenance_requests where id = p_request_id and show_id = p_show_id;
  if not found then return null; end if;

  if p_credential = 'customer' then
    if v_row.source = 'customer' and v_row.created_at > now() - interval '15 minutes' then
      return 'customer';
    end if;
    return null;
  end if;

  select c->>'name' into v_by
    from public.projects p,
         jsonb_array_elements(coalesce(p.project_data->'notificationContacts', '[]'::jsonb)) c
   where p.id = p_show_id
     and c->>'kind' = 'grounds'
     and coalesce(p.project_data->'notificationSecrets'->>(c->>'id'), '') <> ''
     and p.project_data->'notificationSecrets'->>(c->>'id') = p_credential
   limit 1;
  if v_by is null then return null; end if;
  return 'staff:' || v_by;
end;
$$;

revoke all on function public.grounds_photo_credential(uuid, uuid, text) from public;
grant execute on function public.grounds_photo_credential(uuid, uuid, text) to anon, authenticated;

create or replace function public.grounds_photo_upload_allowed(p_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_parts text[] := string_to_array(coalesce(p_name, ''), '/');
  v_show uuid;
  v_req uuid;
begin
  if coalesce(array_length(v_parts, 1), 0) <> 4 then return false; end if;
  begin
    v_show := v_parts[1]::uuid;
    v_req  := v_parts[2]::uuid;
  exception when others then
    return false;
  end;
  if v_parts[4] !~ '^[A-Za-z0-9._-]{1,80}$' then return false; end if;
  return public.grounds_photo_credential(v_show, v_req, v_parts[3]) is not null;
end;
$$;

revoke all on function public.grounds_photo_upload_allowed(text) from public;
grant execute on function public.grounds_photo_upload_allowed(text) to anon, authenticated;

drop policy if exists "grounds-photos upload with secret link" on storage.objects;
create policy "grounds-photos upload with secret link"
  on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'grounds-photos' and public.grounds_photo_upload_allowed(name));

drop policy if exists "grounds-photos staff read" on storage.objects;
create policy "grounds-photos staff read"
  on storage.objects for select to authenticated
  using (bucket_id = 'grounds-photos');

-- Record an uploaded photo on the request (max 8 per request).
create or replace function public.add_grounds_photo(
  p_show_id uuid, p_request_id uuid, p_credential text, p_file text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_who text := public.grounds_photo_credential(p_show_id, p_request_id, p_credential);
  v_by text;
  v_source text;
  v_photos jsonb;
begin
  if v_who is null or coalesce(p_file, '') !~ '^[A-Za-z0-9._-]{1,80}$' then
    raise exception 'This link is not valid' using errcode = '22023';
  end if;
  v_source := case when v_who = 'customer' then 'customer' else 'staff' end;
  v_by := case when v_who = 'customer' then 'Customer' else substr(v_who, 7) end;

  if not exists (
    select 1 from storage.objects
     where bucket_id = 'grounds-photos'
       and name = p_show_id::text || '/' || p_request_id::text || '/' || p_credential || '/' || p_file
  ) then
    raise exception 'Photo not found' using errcode = '22023';
  end if;

  select photos into v_photos from public.maintenance_requests
   where id = p_request_id and show_id = p_show_id for update;
  if jsonb_array_length(v_photos) >= 8 then
    raise exception 'This request already has the maximum number of photos' using errcode = '22023';
  end if;

  v_photos := v_photos || jsonb_build_array(jsonb_build_object(
    'file', p_file, 'folder', p_credential, 'at', now(), 'by', v_by, 'source', v_source));
  update public.maintenance_requests set photos = v_photos where id = p_request_id;
  return jsonb_build_object('photoCount', jsonb_array_length(v_photos));
end;
$$;

revoke all on function public.add_grounds_photo(uuid, uuid, text, text) from public;
grant execute on function public.add_grounds_photo(uuid, uuid, text, text) to anon, authenticated;
