-- Supply one-tap page for staff (Robert, 2026-12-11 "Operations notifications", Phase 4).
--
-- A supply contact (Hay, Shavings...) saved in Notification Settings gets a private link,
-- /notify/<token>. On a phone, with no login, they see the orders for THEIR item only and tap
-- Received / Out for delivery / Delivered, and may add a note.
--
-- Same idea as the grounds staff link (20261214120000_grounds_staff_link.sql):
--   * the credential is project_data.notificationSecrets[contactId] (never on the contact),
--   * a wrong or missing secret gets one generic error,
--   * the functions are SECURITY DEFINER and lock the show row (FOR UPDATE) so a tap can't be
--     overwritten by a save landing at the same moment.
--
-- What the staff member NEVER gets: prices, payments, or the customer's email / phone.
-- What they do get: customer name, who they stable with, barn + stall, item, quantity, status.
--
-- The existing Delivery page / QR functions (get_delivery_line, set_delivery_line_status,
-- get_delivery_sheet) are NOT touched. This writes the same fields they write
-- (itemStatuses[refId].status / stageTimestamps / deliveredBy, activityLog), so the Master List,
-- Load Sheet and calendar show the result with no other change.
--
-- Pre-show contacts see pre-show orders; At-show contacts see at-show re-orders (orderType
-- 'live-supply').

-- ── helper: check the link and say which supply it is for (not callable by the public) ──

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
    v_contact     jsonb;
    v_supply_id   text;
    v_supply_name text;
BEGIN
    IF p_data IS NULL OR COALESCE(p_contact, '') = '' OR COALESCE(p_secret, '') = '' THEN
        RAISE EXCEPTION 'Invalid link' USING ERRCODE = '22023';
    END IF;

    SELECT c INTO v_contact
      FROM jsonb_array_elements(
               CASE WHEN jsonb_typeof(p_data->'notificationContacts') = 'array'
                    THEN p_data->'notificationContacts' ELSE '[]'::jsonb END
           ) AS c
     WHERE c->>'id' = p_contact
       AND c->>'kind' = 'supply'
     LIMIT 1;

    IF v_contact IS NULL
       OR COALESCE(p_data->'notificationSecrets'->>p_contact, '') = ''
       OR p_data->'notificationSecrets'->>p_contact <> p_secret THEN
        RAISE EXCEPTION 'Invalid link' USING ERRCODE = '22023';
    END IF;

    v_supply_id := v_contact->>'supplyId';

    SELECT su->>'name' INTO v_supply_name
      FROM jsonb_array_elements(COALESCE(p_data->'stallingService'->'supplies', '[]'::jsonb)) AS su
     WHERE COALESCE(NULLIF(su->>'id', ''), su->>'name') = v_supply_id
     LIMIT 1;

    RETURN jsonb_build_object(
        'name',       COALESCE(NULLIF(trim(v_contact->>'name'), ''), 'Staff'),
        'phase',      COALESCE(NULLIF(v_contact->>'phase', ''), 'at'),
        'supplyId',   v_supply_id,
        'supplyName', COALESCE(v_supply_name, v_supply_id)
    );
END;
$$;

REVOKE ALL ON FUNCTION public._notify_supply_contact(jsonb, text, text) FROM PUBLIC;

-- ── 1. Does this link work? Returns the contact's name, or null ──────────────

CREATE OR REPLACE FUNCTION public.notify_supply_contact(
    p_show_id    uuid,
    p_contact_id text,
    p_secret     text
)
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

-- ── 2. The orders this contact looks after ───────────────────────────────────

CREATE OR REPLACE FUNCTION public.get_notify_supply(
    p_show_id    uuid,
    p_contact_id text,
    p_secret     text
)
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
BEGIN
    SELECT project_data, project_name INTO v_data, v_name
      FROM public.projects WHERE id = p_show_id;

    v_info := public._notify_supply_contact(v_data, p_contact_id, p_secret);

    FOR v_b IN
        SELECT elem
          FROM jsonb_array_elements(COALESCE(v_data->'stallingService'->'bookings', '[]'::jsonb)) AS elem
         WHERE COALESCE(elem->>'status', '') <> 'cancelled'
           AND ((COALESCE(elem->>'orderType', '') = 'live-supply') = (v_info->>'phase' = 'at'))
         ORDER BY elem->>'createdAt' DESC NULLS LAST
         LIMIT 300
    LOOP
        FOR v_it IN
            SELECT it
              FROM jsonb_array_elements(COALESCE(v_b->'items', '[]'::jsonb)) AS it
             WHERE it->>'type' = 'supply'
               AND COALESCE(it->>'refId', '') <> ''
               AND (it->>'refId' = v_info->>'supplyId' OR it->>'refId' = v_info->>'supplyName')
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
                'atShow',     COALESCE(v_b->>'orderType', '') = 'live-supply',
                'customer',   v_view->>'customer',
                'stableWith', v_view->>'stableWith',
                -- At-show orders carry no assigned stalls; the customer typed their barn instead.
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
        'supplyName',  v_info->>'supplyName',
        'phase',       v_info->>'phase',
        'orders',      v_out
    );
END;
$$;

-- ── 3. Move one order line forward and/or add a note ─────────────────────────
-- p_status: 'received' | 'out_for_delivery' | 'delivered', or NULL for "note only".
-- Forward only: a repeat tap or a wrong tap never undoes a delivery.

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
    v_ok_item  boolean;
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
BEGIN
    IF COALESCE(p_booking_id, '') = '' OR COALESCE(p_ref_id, '') = '' THEN
        RAISE EXCEPTION 'Invalid link' USING ERRCODE = '22023';
    END IF;
    IF p_status IS NOT NULL AND p_status <> '' AND p_status NOT IN ('received', 'out_for_delivery', 'delivered') THEN
        RAISE EXCEPTION 'Status not allowed' USING ERRCODE = '22023';
    END IF;

    -- The lock: a second tap (or a save on the Housing page) waits for this one.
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

    -- The booking must exist, be live, be the right kind (pre-show vs at-show) for this
    -- contact, and really contain this contact's item.
    IF v_booking IS NULL
       OR COALESCE(v_booking->>'status', '') = 'cancelled'
       OR ((COALESCE(v_booking->>'orderType', '') = 'live-supply') <> (v_info->>'phase' = 'at'))
       OR NOT (p_ref_id = v_info->>'supplyId' OR p_ref_id = v_info->>'supplyName') THEN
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

    -- Move forward, one line.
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

    -- Optional note. Plain text, up to 500 characters.
    v_note := left(trim(regexp_replace(COALESCE(p_note, ''), '[[:cntrl:]]', ' ', 'g')), 500);
    IF v_note <> '' THEN
        -- Keep the line's current status on the entry, so an order that still uses the old
        -- order-level status is not read as "new" after a note-only save.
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

    -- Keep the order-level fields (older screens) in step once every supply line is delivered.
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

NOTIFY pgrst, 'reload schema';
