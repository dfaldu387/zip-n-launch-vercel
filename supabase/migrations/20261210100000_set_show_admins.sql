-- Manage Access: the owner AND any Full Admin of a show may change the show's
-- admin list (add, remove, change role / sections). Before this, the page only
-- saved when `projects.user_id = me`, so a Full Admin could never add anyone.
--
-- This function changes ONLY the `admins` column of one show row, and only when
-- the caller is the owner or a Full Admin (an entry with no `role` counts as Full
-- Admin). Section Admins are refused. Safe to run more than once.
--
-- Needs public.is_show_full_admin() from 20261210090000_show_admins_linked_pattern_book.sql.

CREATE OR REPLACE FUNCTION public.set_show_admins(p_show_id uuid, p_admins jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_rows integer;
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
