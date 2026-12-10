-- Step 8 "Admin & Owner Assignment" (Admin, Owner, Second Admin) now gives real access.
--
-- Until now those fields were only text on the page; access came only from Manage Access.
-- Robert: "the owner always has everything; the admin and any second admin have full access."
--
-- How: a trigger on projects. Whenever a SHOW is saved, the emails in
-- project_data.adminOwner (adminEmail, secondAdminEmail, ownerEmail) are matched to
-- EquiPatterns accounts. Each match is put in the show's admins list as a Full Admin,
-- tagged source = 'step8'. Take the email out of Step 8 and the entry is removed again.
--
--   * Only members: an email with no account is skipped (they get access on the next save
--     after they create the account).
--   * The show's own owner is never added to their own list.
--   * Someone already in the list (added in Manage Access) is left exactly as they are.
--   * Only the owner or a Full Admin can cause a change. A Section Admin who can edit Step 8
--     cannot use it to hand out Full Admin access.
--
-- The last statement runs the trigger once over existing shows. Safe to run twice.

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

    -- Keep everything except Step 8 entries whose email is no longer in Step 8.
    SELECT COALESCE(jsonb_agg(a), '[]'::jsonb) INTO v_list
    FROM jsonb_array_elements(v_cur) a
    WHERE COALESCE(a->>'source', '') <> 'step8' OR lower(a->>'email') = ANY (v_emails);

    -- Add members who are in Step 8 and not in the list yet.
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

DROP TRIGGER IF EXISTS sync_step8_admins ON public.projects;
CREATE TRIGGER sync_step8_admins
    BEFORE INSERT OR UPDATE OF project_data ON public.projects
    FOR EACH ROW
    WHEN (NEW.project_type = 'show')
    EXECUTE FUNCTION public.sync_step8_admins();

-- One-time: apply it to shows that already have Step 8 emails.
UPDATE public.projects
   SET project_data = project_data
 WHERE project_type = 'show'
   AND jsonb_typeof(project_data->'adminOwner') = 'object'
   AND (COALESCE(btrim(project_data->'adminOwner'->>'adminEmail'), '') <> ''
     OR COALESCE(btrim(project_data->'adminOwner'->>'secondAdminEmail'), '') <> ''
     OR COALESCE(btrim(project_data->'adminOwner'->>'ownerEmail'), '') <> '');
