-- Manage Access: member check by email + invite people who are not members yet.
-- Robert 2026-12-14: the admin picker must not list members (their emails would be public).
-- Instead the owner types an email and is told "Verified member" or "Non-member".
--
-- 1. check_member_email(p_email)   -> { isMember, userId }   (signed-in show owners / admins only)
-- 2. set_show_admins()             -> also accepts a NEW entry with invited = true and no user_id.
--    That person gets access automatically once they create an account with that same email
--    (is_show_full_admin and the app both already match admins by e-mail).
-- Safe to run twice.

CREATE OR REPLACE FUNCTION public.check_member_email(p_email text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_email text := lower(btrim(COALESCE(p_email, '')));
    v_uid   uuid;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Not signed in' USING ERRCODE = '42501';
    END IF;
    -- Only people who run a show may ask (stops this being used to scan for members).
    IF NOT EXISTS (
        SELECT 1 FROM public.projects p
         WHERE p.project_type = 'show'
           AND (
                p.user_id = auth.uid()
             OR EXISTS (
                  SELECT 1
                    FROM jsonb_array_elements(
                           CASE WHEN jsonb_typeof(to_jsonb(p.admins)) = 'array'
                                THEN to_jsonb(p.admins) ELSE '[]'::jsonb END
                         ) a
                   WHERE NULLIF(a->>'user_id', '')::uuid = auth.uid()
                      OR lower(a->>'email') = lower(auth.jwt() ->> 'email')
                )
           )
    ) THEN
        RAISE EXCEPTION 'Only show owners and admins can check members' USING ERRCODE = '42501';
    END IF;
    IF v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
        RETURN jsonb_build_object('isMember', false, 'userId', NULL);
    END IF;

    SELECT u.id INTO v_uid FROM auth.users u WHERE lower(u.email) = v_email LIMIT 1;
    RETURN jsonb_build_object('isMember', v_uid IS NOT NULL, 'userId', v_uid);
END;
$$;

REVOKE ALL ON FUNCTION public.check_member_email(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.check_member_email(text) TO authenticated;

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
        IF v_uid IS NULL THEN
            -- A person who is not a member yet may be invited by e-mail.
            IF COALESCE(v_entry->>'invited', 'false') = 'true'
               AND lower(COALESCE(v_entry->>'email', '')) ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
                CONTINUE;
            END IF;
            RAISE EXCEPTION 'Only EquiPatterns members can be admins (% has no account)', COALESCE(v_entry->>'email', 'this person')
                USING ERRCODE = '22023';
        END IF;
        IF NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = v_uid) THEN
            RAISE EXCEPTION 'Only EquiPatterns members can be admins (% has no account)', COALESCE(v_entry->>'email', 'this person')
                USING ERRCODE = '22023';
        END IF;
    END LOOP;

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

NOTIFY pgrst, 'reload schema';
