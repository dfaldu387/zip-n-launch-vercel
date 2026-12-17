-- Trailer information (Robert, 2026-12-17): a request SEPARATE from the health papers.
-- The exhibitor types the trailer's license plate and type on the same private link page
-- (opened with ?for=trailer). Stored on the booking as
--   booking.trailerInfo = { licensePlate, trailerType, updatedAt, viaLink }
-- Every answer also goes into the booking's Activity Log. Uses the SAME link secret as the
-- health papers (project_data.horseDocSecrets). Safe to run twice. Nothing existing changes.

CREATE OR REPLACE FUNCTION public.get_trailer_info(
    p_show_id    uuid,
    p_booking_id text,
    p_secret     text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_data    jsonb;
    v_booking jsonb;
BEGIN
    IF p_show_id IS NULL OR COALESCE(p_booking_id, '') = '' OR COALESCE(p_secret, '') = '' THEN
        RAISE EXCEPTION 'Invalid link' USING ERRCODE = '22023';
    END IF;

    SELECT project_data INTO v_data FROM public.projects WHERE id = p_show_id;

    SELECT elem INTO v_booking
      FROM jsonb_array_elements(COALESCE(v_data->'stallingService'->'bookings', '[]'::jsonb)) AS elem
     WHERE elem->>'id' = p_booking_id
     LIMIT 1;

    IF v_booking IS NULL
       OR COALESCE(v_data->'horseDocSecrets'->>p_booking_id, '') = ''
       OR v_data->'horseDocSecrets'->>p_booking_id <> p_secret
       OR v_booking->>'status' = 'cancelled' THEN
        RAISE EXCEPTION 'Invalid link' USING ERRCODE = '22023';
    END IF;

    RETURN jsonb_build_object(
        'licensePlate', COALESCE(v_booking->'trailerInfo'->>'licensePlate', ''),
        'trailerType',  COALESCE(v_booking->'trailerInfo'->>'trailerType', ''),
        'updatedAt',    v_booking->'trailerInfo'->>'updatedAt'
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.set_trailer_info(
    p_show_id    uuid,
    p_booking_id text,
    p_secret     text,
    p_plate      text,
    p_type       text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_data     jsonb;
    v_bookings jsonb;
    v_booking  jsonb;
    v_index    int;
    v_plate    text := left(trim(regexp_replace(COALESCE(p_plate, ''), '[[:cntrl:]]', ' ', 'g')), 20);
    v_type     text := left(trim(regexp_replace(COALESCE(p_type, ''), '[[:cntrl:]]', ' ', 'g')), 40);
    v_log      jsonb;
    v_info     jsonb;
    v_now      text := to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"');
BEGIN
    IF p_show_id IS NULL OR COALESCE(p_booking_id, '') = '' OR COALESCE(p_secret, '') = '' THEN
        RAISE EXCEPTION 'Invalid link' USING ERRCODE = '22023';
    END IF;
    IF v_plate = '' AND v_type = '' THEN
        RAISE EXCEPTION 'Please type the license plate and the trailer type' USING ERRCODE = '22023';
    END IF;

    SELECT project_data INTO v_data FROM public.projects WHERE id = p_show_id FOR UPDATE;

    v_bookings := COALESCE(v_data->'stallingService'->'bookings', '[]'::jsonb);

    SELECT ord - 1, elem INTO v_index, v_booking
      FROM jsonb_array_elements(v_bookings) WITH ORDINALITY AS t(elem, ord)
     WHERE elem->>'id' = p_booking_id
     LIMIT 1;

    IF v_booking IS NULL
       OR COALESCE(v_data->'horseDocSecrets'->>p_booking_id, '') = ''
       OR v_data->'horseDocSecrets'->>p_booking_id <> p_secret
       OR v_booking->>'status' = 'cancelled' THEN
        RAISE EXCEPTION 'Invalid link' USING ERRCODE = '22023';
    END IF;

    v_info := jsonb_build_object('licensePlate', v_plate, 'trailerType', v_type, 'updatedAt', v_now, 'viaLink', true);
    v_log := COALESCE(v_booking->'activityLog', '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
        'at', v_now,
        'message', 'Trailer information received: plate ' || COALESCE(NULLIF(v_plate, ''), '-')
                   || ', type ' || COALESCE(NULLIF(v_type, ''), '-') || ' (exhibitor link)'
    ));

    v_booking := v_booking || jsonb_build_object('trailerInfo', v_info, 'activityLog', v_log);

    v_data := jsonb_set(
        v_data,
        '{stallingService,bookings}',
        jsonb_set(v_bookings, ARRAY[v_index::text], v_booking, false),
        true
    );
    UPDATE public.projects SET project_data = v_data WHERE id = p_show_id;

    RETURN jsonb_build_object('licensePlate', v_plate, 'trailerType', v_type, 'updatedAt', v_now);
END;
$$;

REVOKE ALL ON FUNCTION public.get_trailer_info(uuid, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.set_trailer_info(uuid, text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_trailer_info(uuid, text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_trailer_info(uuid, text, text, text, text) TO anon, authenticated;
