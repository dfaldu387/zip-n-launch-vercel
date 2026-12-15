-- Notification Settings, person first (Robert video 2026-12-14).
--
-- One person can now hold several notification roles (Stalls, RV, Hay, Grounds ...). Each role is
-- still one record in project_data.notificationContacts, but the records of one person share a
-- `personId`. The person gets ONE private link:  /notify/<token>  token = showId : personKey : secret
--     personKey = personId, or the record's own id for older records that have no personId.
--     the secret lives in project_data.notificationSecrets[personKey].
-- Older links keep working (their personKey is simply the record id).
--
-- Replaces the functions from 20261214120000_grounds_staff_link.sql and
-- 20261215120000_supply_staff_link.sql so they understand a person with several roles.
-- Needs those two files run first. Safe to run twice.

-- ── helper: the records of one person, only if the secret is right ───────────────
CREATE OR REPLACE FUNCTION public._notify_members(p_data jsonb, p_key text, p_secret text)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = public
AS $$
    SELECT CASE
        WHEN COALESCE(p_key, '') <> '' AND COALESCE(p_secret, '') <> ''
             AND COALESCE(p_data->'notificationSecrets'->>p_key, '') = p_secret
        THEN COALESCE((
            SELECT jsonb_agg(c)
              FROM jsonb_array_elements(
                       CASE WHEN jsonb_typeof(p_data->'notificationContacts') = 'array'
                            THEN p_data->'notificationContacts' ELSE '[]'::jsonb END
                   ) AS c
             WHERE COALESCE(NULLIF(c->>'personId', ''), c->>'id') = p_key
        ), '[]'::jsonb)
        ELSE '[]'::jsonb
    END;
$$;

REVOKE ALL ON FUNCTION public._notify_members(jsonb, text, text) FROM PUBLIC;

-- ── supply: which supplies (and phases) does this link cover? ─────────────────────
CREATE OR REPLACE FUNCTION public._notify_supply_contact(
    p_data    jsonb,
    p_contact text,
    p_secret  text
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path = public
AS $$
DECLARE
    v_members  jsonb;
    v_supplies jsonb;
    v_name     text;
BEGIN
    IF p_data IS NULL OR COALESCE(p_contact, '') = '' OR COALESCE(p_secret, '') = '' THEN
        RAISE EXCEPTION 'Invalid link' USING ERRCODE = '22023';
    END IF;

    v_members := public._notify_members(p_data, p_contact, p_secret);

    SELECT jsonb_agg(jsonb_build_object(
               'supplyId',   m->>'supplyId',
               'supplyName', COALESCE((
                   SELECT su->>'name'
                     FROM jsonb_array_elements(COALESCE(p_data->'stallingService'->'supplies', '[]'::jsonb)) AS su
                    WHERE COALESCE(NULLIF(su->>'id', ''), su->>'name') = m->>'supplyId'
                    LIMIT 1), m->>'supplyId'),
               'phase',      COALESCE(NULLIF(m->>'phase', ''), 'at')
           ))
      INTO v_supplies
      FROM jsonb_array_elements(v_members) AS m
     WHERE m->>'kind' = 'supply' AND COALESCE(m->>'supplyId', '') <> '';

    IF v_supplies IS NULL THEN
        RAISE EXCEPTION 'Invalid link' USING ERRCODE = '22023';
    END IF;

    SELECT COALESCE(NULLIF(trim(m->>'name'), ''), 'Staff') INTO v_name
      FROM jsonb_array_elements(v_members) AS m LIMIT 1;

    RETURN jsonb_build_object('name', v_name, 'supplies', v_supplies);
END;
$$;

REVOKE ALL ON FUNCTION public._notify_supply_contact(jsonb, text, text) FROM PUBLIC;

-- ── what is behind this link: supplies, grounds, or both ──────────────────────────
CREATE OR REPLACE FUNCTION public.notify_link_info(p_show_id uuid, p_contact_id text, p_secret text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_data    jsonb;
    v_members jsonb;
BEGIN
    SELECT project_data INTO v_data FROM public.projects WHERE id = p_show_id;
    v_members := public._notify_members(v_data, p_contact_id, p_secret);
    IF v_members = '[]'::jsonb THEN RETURN NULL; END IF;
    RETURN jsonb_build_object(
        'name',        COALESCE((SELECT NULLIF(trim(m->>'name'), '') FROM jsonb_array_elements(v_members) m LIMIT 1), 'Staff'),
        'hasSupply',   EXISTS (SELECT 1 FROM jsonb_array_elements(v_members) m WHERE m->>'kind' = 'supply'),
        'hasGrounds',  EXISTS (SELECT 1 FROM jsonb_array_elements(v_members) m WHERE m->>'kind' = 'grounds')
    );
END;
$$;

REVOKE ALL ON FUNCTION public.notify_link_info(uuid, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.notify_link_info(uuid, text, text) TO anon, authenticated;

-- ── supply: does this link work? (name, or null) ─────────────────────────────────
CREATE OR REPLACE FUNCTION public.notify_supply_contact(p_show_id uuid, p_contact_id text, p_secret text)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_data jsonb;
BEGIN
    SELECT project_data INTO v_data FROM public.projects WHERE id = p_show_id;
    RETURN public._notify_supply_contact(v_data, p_contact_id, p_secret)->>'name';
EXCEPTION WHEN SQLSTATE '22023' THEN
    RETURN NULL;
END;
$$;

-- ── supply: the orders this person looks after ───────────────────────────────────
CREATE OR REPLACE FUNCTION public.get_notify_supply(p_show_id uuid, p_contact_id text, p_secret text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_data jsonb;
    v_name text;
    v_info jsonb;
    v_out  jsonb := '[]'::jsonb;
    v_b    jsonb;
    v_it   jsonb;
    v_view jsonb;
    v_line jsonb;
    v_ref  text;
    v_st   jsonb;
    v_live boolean;
BEGIN
    SELECT project_data, project_name INTO v_data, v_name
      FROM public.projects WHERE id = p_show_id;

    v_info := public._notify_supply_contact(v_data, p_contact_id, p_secret);

    FOR v_b IN
        SELECT elem
          FROM jsonb_array_elements(COALESCE(v_data->'stallingService'->'bookings', '[]'::jsonb)) AS elem
         WHERE COALESCE(elem->>'status', '') <> 'cancelled'
         ORDER BY elem->>'createdAt' DESC NULLS LAST
         LIMIT 300
    LOOP
        v_live := COALESCE(v_b->>'orderType', '') = 'live-supply';
        FOR v_it IN
            SELECT it
              FROM jsonb_array_elements(COALESCE(v_b->'items', '[]'::jsonb)) AS it
             WHERE it->>'type' = 'supply'
               AND COALESCE(it->>'refId', '') <> ''
               AND EXISTS (
                   SELECT 1 FROM jsonb_array_elements(v_info->'supplies') s
                    WHERE (it->>'refId' = s->>'supplyId' OR it->>'refId' = s->>'supplyName')
                      AND v_live = (s->>'phase' = 'at')
               )
        LOOP
            v_ref  := v_it->>'refId';
            v_view := public._delivery_line_view(v_data, v_b, v_name, ARRAY[v_ref]);
            v_line := v_view->'items'->0;
            v_st   := v_b->'itemStatuses'->v_ref;

            IF v_line IS NULL THEN CONTINUE; END IF;

            v_out := v_out || jsonb_build_array(jsonb_build_object(
                'bookingId',  v_b->>'id',
                'refId',      v_ref,
                'orderRef',   v_view->>'orderRef',
                'atShow',     v_live,
                'customer',   v_view->>'customer',
                'stableWith', v_view->>'stableWith',
                'barn',       COALESCE(NULLIF(v_view->>'barn', ''), NULLIF(v_b->>'barnName', ''), ''),
                'stalls',     v_view->>'stalls',
                'item',       v_line->>'name',
                'qty',        v_line->'qty',
                'unit',       v_line->>'unit',
                'status',     v_line->>'status',
                'createdAt',  v_b->>'createdAt',
                'stamps',     COALESCE(v_st->'stageTimestamps', '{}'::jsonb),
                'notes',      COALESCE(v_st->'notes', '[]'::jsonb)
            ));
        END LOOP;
    END LOOP;

    RETURN jsonb_build_object(
        'contactName', v_info->>'name',
        'showName',    v_name,
        'supplyName',  (SELECT string_agg(DISTINCT s->>'supplyName', ', ') FROM jsonb_array_elements(v_info->'supplies') s),
        'phase',       CASE
                         WHEN (SELECT count(DISTINCT s->>'phase') FROM jsonb_array_elements(v_info->'supplies') s) > 1 THEN 'both'
                         ELSE (SELECT s->>'phase' FROM jsonb_array_elements(v_info->'supplies') s LIMIT 1)
                       END,
        'orders',      v_out
    );
END;
$$;

-- ── supply: move one order line forward and/or add a note ────────────────────────
CREATE OR REPLACE FUNCTION public.set_notify_supply_status(
    p_show_id    uuid,
    p_contact_id text,
    p_secret     text,
    p_booking_id text,
    p_ref_id     text,
    p_status     text,
    p_note       text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_data     jsonb;
    v_name     text;
    v_info     jsonb;
    v_bookings jsonb;
    v_booking  jsonb;
    v_index    int;
    v_legacy   text;
    v_statuses jsonb;
    v_entry    jsonb;
    v_log      jsonb;
    v_cur      text;
    v_stamps   jsonb;
    v_label    text;
    v_line_nm  text;
    v_now      text := to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"');
    v_who      text;
    v_note     text;
    v_changed  boolean := false;
    v_all_done boolean;
    v_live     boolean;
BEGIN
    IF COALESCE(p_booking_id, '') = '' OR COALESCE(p_ref_id, '') = '' THEN
        RAISE EXCEPTION 'Invalid link' USING ERRCODE = '22023';
    END IF;
    IF p_status IS NOT NULL AND p_status <> '' AND p_status NOT IN ('received', 'out_for_delivery', 'delivered') THEN
        RAISE EXCEPTION 'Status not allowed' USING ERRCODE = '22023';
    END IF;

    SELECT project_data, project_name INTO v_data, v_name
      FROM public.projects WHERE id = p_show_id
       FOR UPDATE;

    v_info := public._notify_supply_contact(v_data, p_contact_id, p_secret);
    v_who  := v_info->>'name';

    v_bookings := COALESCE(v_data->'stallingService'->'bookings', '[]'::jsonb);

    SELECT ord - 1, elem INTO v_index, v_booking
      FROM jsonb_array_elements(v_bookings) WITH ORDINALITY AS t(elem, ord)
     WHERE elem->>'id' = p_booking_id
     LIMIT 1;

    IF v_booking IS NULL OR COALESCE(v_booking->>'status', '') = 'cancelled' THEN
        RAISE EXCEPTION 'Invalid link' USING ERRCODE = '22023';
    END IF;
    v_live := COALESCE(v_booking->>'orderType', '') = 'live-supply';
    -- The booking kind (pre-show vs at-show) and the item must match one of this person's supplies.
    IF NOT EXISTS (
        SELECT 1 FROM jsonb_array_elements(v_info->'supplies') s
         WHERE (p_ref_id = s->>'supplyId' OR p_ref_id = s->>'supplyName')
           AND v_live = (s->>'phase' = 'at')
    ) THEN
        RAISE EXCEPTION 'Invalid link' USING ERRCODE = '22023';
    END IF;

    SELECT it->>'name' INTO v_line_nm
      FROM jsonb_array_elements(COALESCE(v_booking->'items', '[]'::jsonb)) AS it
     WHERE it->>'type' = 'supply' AND it->>'refId' = p_ref_id
     LIMIT 1;
    IF v_line_nm IS NULL THEN
        RAISE EXCEPTION 'Invalid link' USING ERRCODE = '22023';
    END IF;
    v_line_nm := trim(regexp_replace(COALESCE(v_line_nm, 'Item'), '\s*×\s*\d+\s*$', ''));

    v_legacy := CASE
        WHEN v_booking->>'fulfillmentStatus' = 'fulfilled' THEN 'delivered'
        ELSE COALESCE(NULLIF(v_booking->>'fulfillmentStatus', ''), 'new')
    END;
    v_statuses := COALESCE(v_booking->'itemStatuses', '{}'::jsonb);
    v_log      := COALESCE(v_booking->'activityLog', '[]'::jsonb);
    v_cur      := COALESCE(NULLIF(v_statuses->p_ref_id->>'status', ''), v_legacy);

    IF p_status IS NOT NULL AND p_status <> ''
       AND public._delivery_stage_index(p_status) > public._delivery_stage_index(v_cur) THEN
        v_label  := CASE p_status
                        WHEN 'delivered' THEN 'Delivered'
                        WHEN 'out_for_delivery' THEN 'Out for delivery'
                        ELSE 'Received' END;
        v_stamps := COALESCE(v_statuses->p_ref_id->'stageTimestamps', '{}'::jsonb)
                    || jsonb_build_object(p_status, v_now);
        v_entry  := COALESCE(v_statuses->p_ref_id, '{}'::jsonb)
                    || jsonb_build_object('status', p_status, 'stageTimestamps', v_stamps, 'handledBy', v_who)
                    || CASE WHEN p_status = 'delivered' THEN jsonb_build_object('deliveredBy', v_who) ELSE '{}'::jsonb END;
        v_statuses := jsonb_set(v_statuses, ARRAY[p_ref_id], v_entry, true);
        v_log := v_log || jsonb_build_array(jsonb_build_object(
            'at', v_now,
            'message', v_line_nm || ' marked ' || v_label || ' by ' || v_who
        ));
        v_cur     := p_status;
        v_changed := true;
    END IF;

    v_note := left(trim(regexp_replace(COALESCE(p_note, ''), '[[:cntrl:]]', ' ', 'g')), 500);
    IF v_note <> '' THEN
        v_entry := COALESCE(v_statuses->p_ref_id, jsonb_build_object('status', v_cur));
        v_entry := v_entry || jsonb_build_object(
            'notes',
            COALESCE(v_entry->'notes', '[]'::jsonb)
                || jsonb_build_array(jsonb_build_object('at', v_now, 'by', v_who, 'text', v_note))
        );
        v_statuses := jsonb_set(v_statuses, ARRAY[p_ref_id], v_entry, true);
    END IF;

    IF NOT v_changed AND v_note = '' THEN
        RETURN jsonb_build_object('changed', false, 'status', v_cur);
    END IF;

    v_booking := v_booking || jsonb_build_object('itemStatuses', v_statuses, 'activityLog', v_log);

    SELECT bool_and(COALESCE(NULLIF(v_statuses->(it->>'refId')->>'status', ''), v_legacy) = 'delivered')
      INTO v_all_done
      FROM jsonb_array_elements(COALESCE(v_booking->'items', '[]'::jsonb)) AS it
     WHERE it->>'type' = 'supply' AND COALESCE(it->>'refId', '') <> '';

    IF COALESCE(v_all_done, false) THEN
        v_booking := v_booking || jsonb_build_object('fulfillmentStatus', 'delivered', 'fulfilledAt', v_now);
    END IF;

    v_data := jsonb_set(
        v_data,
        '{stallingService,bookings}',
        jsonb_set(v_bookings, ARRAY[v_index::text], v_booking, false),
        true
    );

    UPDATE public.projects SET project_data = v_data WHERE id = p_show_id;

    RETURN jsonb_build_object('changed', v_changed, 'status', v_cur);
END;
$$;

REVOKE ALL ON FUNCTION public.notify_supply_contact(uuid, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_notify_supply(uuid, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.set_notify_supply_status(uuid, text, text, text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.notify_supply_contact(uuid, text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_notify_supply(uuid, text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_notify_supply_status(uuid, text, text, text, text, text, text) TO anon, authenticated;

-- ── grounds: does this link work? (name, or null) ────────────────────────────────
create or replace function public.notify_grounds_contact(p_show_id uuid, p_contact_id text, p_secret text)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select m->>'name'
    from public.projects p,
         jsonb_array_elements(public._notify_members(p.project_data, p_contact_id, p_secret)) m
   where p.id = p_show_id
     and m->>'kind' = 'grounds'
   limit 1;
$$;

revoke all on function public.notify_grounds_contact(uuid, text, text) from public;
grant execute on function public.notify_grounds_contact(uuid, text, text) to anon, authenticated;

-- ── grounds photos: who is behind this credential? ───────────────────────────────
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
     and coalesce(p.project_data->'notificationSecrets'->>coalesce(nullif(c->>'personId', ''), c->>'id'), '') <> ''
     and p.project_data->'notificationSecrets'->>coalesce(nullif(c->>'personId', ''), c->>'id') = p_credential
   limit 1;
  if v_by is null then return null; end if;
  return 'staff:' || v_by;
end;
$$;

revoke all on function public.grounds_photo_credential(uuid, uuid, text) from public;
grant execute on function public.grounds_photo_credential(uuid, uuid, text) to anon, authenticated;

NOTIFY pgrst, 'reload schema';
