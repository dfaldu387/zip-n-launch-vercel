-- Step 8 Admin / Second Admin / Owner always get FULL access, even when the person was
-- already added in Manage Access as a Section Admin.
--
-- Replaces sync_step8_admins() from 20261210140000_step8_admins_get_access.sql. Changes:
--   * A member named in Step 8 who is in the list as a Section Admin is upgraded to Full Admin.
--     Their old role + sections are kept in `step8_prev`.
--   * When their email leaves Step 8 they go back to that old role + sections
--     (an entry that Step 8 itself created, with no `step8_prev`, is removed as before).
-- Everything else (members only, the show owner is never listed, only the owner or a Full Admin
-- can cause a change) is unchanged. The last statement re-applies it to existing shows.
-- Safe to run twice.

CREATE OR REPLACE FUNCTION public.sync_step8_admins()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_ao      jsonb;
    v_cur     jsonb;
    v_list    jsonb;
    v_emails  text[] := ARRAY[]::text[];
    v_e       text;
    v_actor   uuid := auth.uid();
    v_u       record;
BEGIN
    IF NEW.project_type IS DISTINCT FROM 'show' THEN RETURN NEW; END IF;

    v_cur := CASE WHEN jsonb_typeof(to_jsonb(NEW.admins)) = 'array' THEN to_jsonb(NEW.admins) ELSE '[]'::jsonb END;

    -- Only the owner or a Full Admin may change who gets access this way.
    IF v_actor IS NOT NULL AND v_actor IS DISTINCT FROM NEW.user_id THEN
        IF NOT EXISTS (
            SELECT 1 FROM jsonb_array_elements(v_cur) a
            WHERE (NULLIF(a->>'user_id', '')::uuid = v_actor OR lower(a->>'email') = lower(auth.jwt() ->> 'email'))
              AND COALESCE(a->>'role', 'full_admin') = 'full_admin'
        ) THEN
            RETURN NEW;
        END IF;
    END IF;

    v_ao := NEW.project_data->'adminOwner';
    IF jsonb_typeof(v_ao) = 'object' THEN
        FOREACH v_e IN ARRAY ARRAY[v_ao->>'adminEmail', v_ao->>'secondAdminEmail', v_ao->>'ownerEmail'] LOOP
            IF v_e IS NOT NULL AND btrim(v_e) <> '' THEN
                v_emails := v_emails || lower(btrim(v_e));
            END IF;
        END LOOP;
    END IF;

    SELECT COALESCE(jsonb_agg(
        CASE
            -- In Step 8 but only a Section Admin: upgrade, remember the old access.
            WHEN lower(a->>'email') = ANY (v_emails)
                 AND COALESCE(a->>'role', 'full_admin') = 'section_admin'
                 AND COALESCE(a->>'source', '') <> 'step8'
                THEN (a - 'sections') || jsonb_build_object(
                        'role', 'full_admin',
                        'sections', '[]'::jsonb,
                        'source', 'step8',
                        'step8_prev', jsonb_build_object('role', a->>'role', 'sections', COALESCE(a->'sections', '[]'::jsonb)))
            -- Left Step 8 and was upgraded before: back to the old Section Admin access.
            WHEN COALESCE(a->>'source', '') = 'step8'
                 AND NOT (lower(a->>'email') = ANY (v_emails))
                 AND a ? 'step8_prev'
                THEN (a - 'source' - 'step8_prev') || jsonb_build_object(
                        'role', a->'step8_prev'->>'role',
                        'sections', COALESCE(a->'step8_prev'->'sections', '[]'::jsonb))
            ELSE a
        END), '[]'::jsonb)
    INTO v_list
    FROM jsonb_array_elements(v_cur) a
    -- Left Step 8 and was created by Step 8: removed.
    WHERE NOT (COALESCE(a->>'source', '') = 'step8'
               AND NOT (lower(a->>'email') = ANY (v_emails))
               AND NOT (a ? 'step8_prev'));

    -- Add members who are in Step 8 and not in the list at all.
    FOR v_u IN
        SELECT u.id, u.email, u.raw_user_meta_data->>'full_name' AS full_name
        FROM auth.users u
        WHERE lower(u.email) = ANY (v_emails)
    LOOP
        IF v_u.id = NEW.user_id THEN CONTINUE; END IF;
        IF EXISTS (
            SELECT 1 FROM jsonb_array_elements(v_list) a
            WHERE lower(a->>'email') = lower(v_u.email) OR NULLIF(a->>'user_id', '')::uuid = v_u.id
        ) THEN
            CONTINUE;
        END IF;
        v_list := v_list || jsonb_build_array(jsonb_build_object(
            'user_id', v_u.id,
            'email', v_u.email,
            'full_name', v_u.full_name,
            'added_at', now(),
            'role', 'full_admin',
            'sections', '[]'::jsonb,
            'source', 'step8'
        ));
    END LOOP;

    IF v_list IS DISTINCT FROM v_cur THEN
        -- jsonb_populate_record converts the value to whatever type the admins column has.
        NEW := jsonb_populate_record(NEW, jsonb_build_object('admins', v_list));
    END IF;
    RETURN NEW;
END;
$$;

-- One-time: re-apply to shows that already have Step 8 emails.
UPDATE public.projects
   SET project_data = project_data
 WHERE project_type = 'show'
   AND jsonb_typeof(project_data->'adminOwner') = 'object'
   AND (COALESCE(btrim(project_data->'adminOwner'->>'adminEmail'), '') <> ''
     OR COALESCE(btrim(project_data->'adminOwner'->>'secondAdminEmail'), '') <> ''
     OR COALESCE(btrim(project_data->'adminOwner'->>'ownerEmail'), '') <> '');
