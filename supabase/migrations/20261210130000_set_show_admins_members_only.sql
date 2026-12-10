-- Only EquiPatterns members (people with an account) can be added as show admins.
--
-- Replaces set_show_admins() from 20261210100000_set_show_admins.sql. Same rules
-- (owner or Full Admin only, only the admins column changes) plus: every person
-- who is NEW in the list must carry a user_id that belongs to a real account.
-- People already in the list (older "invited by email" entries) are left alone,
-- so saving never fails because of someone added before this rule.
-- Safe to run twice.

CREATE OR REPLACE FUNCTION public.set_show_admins(p_show_id uuid, p_admins jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_rows     integer;
    v_current  jsonb;
    v_entry    jsonb;
    v_uid      uuid;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Not signed in' USING ERRCODE = '42501';
    END IF;
    IF p_admins IS NULL OR jsonb_typeof(p_admins) <> 'array' THEN
        RAISE EXCEPTION 'admins must be a JSON array' USING ERRCODE = '22023';
    END IF;
    IF NOT public.is_show_full_admin(p_show_id) THEN
        RAISE EXCEPTION 'Only the owner or a Full Admin can change who has access' USING ERRCODE = '42501';
    END IF;

    SELECT CASE WHEN jsonb_typeof(to_jsonb(p.admins)) = 'array' THEN to_jsonb(p.admins) ELSE '[]'::jsonb END
      INTO v_current
      FROM public.projects p
     WHERE p.id = p_show_id AND p.project_type = 'show';
    IF v_current IS NULL THEN
        RAISE EXCEPTION 'Show not found' USING ERRCODE = 'P0002';
    END IF;

    FOR v_entry IN SELECT * FROM jsonb_array_elements(p_admins) LOOP
        -- Already in the list: not checked again.
        IF EXISTS (
            SELECT 1 FROM jsonb_array_elements(v_current) c
            WHERE lower(c->>'email') = lower(v_entry->>'email')
        ) THEN
            CONTINUE;
        END IF;
        v_uid := NULLIF(v_entry->>'user_id', '')::uuid;
        IF v_uid IS NULL OR NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = v_uid) THEN
            RAISE EXCEPTION 'Only EquiPatterns members can be admins (% has no account)', COALESCE(v_entry->>'email', 'this person')
                USING ERRCODE = '22023';
        END IF;
    END LOOP;

    -- The value is passed as a quoted literal so it is converted to whatever
    -- type the admins column has (jsonb or json).
    EXECUTE format(
        'UPDATE public.projects SET admins = %L WHERE id = %L AND project_type = %L',
        p_admins::text, p_show_id, 'show'
    );
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    IF v_rows = 0 THEN
        RAISE EXCEPTION 'Show not found' USING ERRCODE = 'P0002';
    END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.set_show_admins(uuid, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.set_show_admins(uuid, jsonb) TO authenticated;
