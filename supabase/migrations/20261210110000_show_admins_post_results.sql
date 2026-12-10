-- Only the show owner and the show's admins can post results.
--
-- The scoring tables said "Show owners and admins" but their rules checked only
-- the project owner (and site admins). A show admin added in Manage Access could
-- not read or save scores, mark a class Final or post results. This adds the show
-- admins, using the same Manage Access list the app already uses:
--
--   owner                         yes
--   Full Admin (or no role)       yes
--   Section Admin                 only with "Results Entry" or "Patterns & Scoresheets"
--   anyone else                   no (their existing access is unchanged)
--
-- Additive only: the existing owner / site-admin policies are not touched.
-- Run this in the Supabase SQL editor BEFORE deploying. Safe to run twice.

CREATE OR REPLACE FUNCTION public.can_post_show_results(p_show text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT CASE
        WHEN p_show ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
            EXISTS (
                SELECT 1
                FROM public.projects p
                WHERE p.id = p_show::uuid
                  AND (
                        p.user_id = auth.uid()
                     OR EXISTS (
                          SELECT 1
                          FROM jsonb_array_elements(
                                 CASE WHEN jsonb_typeof(to_jsonb(p.admins)) = 'array'
                                      THEN to_jsonb(p.admins) ELSE '[]'::jsonb END
                               ) AS a
                          WHERE (
                                  NULLIF(a->>'user_id', '')::uuid = auth.uid()
                               OR lower(a->>'email') = lower(auth.jwt() ->> 'email')
                                )
                            AND (
                                  COALESCE(a->>'role', 'full_admin') = 'full_admin'
                               OR (jsonb_typeof(a->'sections') = 'array'
                                   AND (a->'sections') ?| ARRAY['results', 'patternsScoresheets'])
                                )
                        )
                  )
            )
        ELSE false
    END;
$$;

GRANT EXECUTE ON FUNCTION public.can_post_show_results(text) TO authenticated;

DROP POLICY IF EXISTS "Show admins manage scoring entries" ON public.scoring_entries;
CREATE POLICY "Show admins manage scoring entries"
  ON public.scoring_entries FOR ALL TO authenticated
  USING (public.can_post_show_results(show_id))
  WITH CHECK (public.can_post_show_results(show_id));

DROP POLICY IF EXISTS "Show admins manage scoring class results" ON public.scoring_class_results;
CREATE POLICY "Show admins manage scoring class results"
  ON public.scoring_class_results FOR ALL TO authenticated
  USING (public.can_post_show_results(show_id))
  WITH CHECK (public.can_post_show_results(show_id));

DROP POLICY IF EXISTS "Show admins manage scoring class settings" ON public.scoring_class_settings;
CREATE POLICY "Show admins manage scoring class settings"
  ON public.scoring_class_settings FOR ALL TO authenticated
  USING (public.can_post_show_results(show_id))
  WITH CHECK (public.can_post_show_results(show_id));

DROP POLICY IF EXISTS "Show admins manage scoring show settings" ON public.scoring_show_settings;
CREATE POLICY "Show admins manage scoring show settings"
  ON public.scoring_show_settings FOR ALL TO authenticated
  USING (public.can_post_show_results(show_id))
  WITH CHECK (public.can_post_show_results(show_id));

DROP POLICY IF EXISTS "Show admins manage scoring locks" ON public.scoring_locked_sheets;
CREATE POLICY "Show admins manage scoring locks"
  ON public.scoring_locked_sheets FOR ALL TO authenticated
  USING (public.can_post_show_results(show_id))
  WITH CHECK (public.can_post_show_results(show_id));

-- Preview before publishing: the owner, site admins AND show admins see posted
-- results on the public page (same function as before, one rule changed).
CREATE OR REPLACE FUNCTION public.get_public_class_results(p_project_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_published boolean;
    v_staff     boolean := false;
    v_sheets    jsonb;
BEGIN
    IF p_project_id IS NULL THEN
        RETURN jsonb_build_object('published', false, 'sheets', '[]'::jsonb);
    END IF;

    v_published := public.show_results_published(p_project_id::text);

    IF auth.uid() IS NOT NULL THEN
        v_staff := public.is_admin() OR public.can_post_show_results(p_project_id::text);
    END IF;

    IF NOT (v_published OR v_staff) THEN
        RETURN jsonb_build_object('published', false, 'sheets', '[]'::jsonb);
    END IF;

    SELECT COALESCE(jsonb_agg(x.public_sheet), '[]'::jsonb) INTO v_sheets
    FROM (
        SELECT r.public_sheet,
               count(*) OVER (PARTITION BY r.public_sheet->>'classKey') AS judges_posted
        FROM public.scoring_class_results r
        WHERE r.show_id = p_project_id::text
          AND r.posted_at IS NOT NULL
          AND r.public_sheet IS NOT NULL
    ) x
    -- A judge who reopens a class drops out, and the whole class hides until posted again.
    WHERE x.judges_posted >= COALESCE((x.public_sheet->>'judgeCount')::int, 1);

    RETURN jsonb_build_object('published', v_published, 'sheets', v_sheets);
END;
$$;

REVOKE ALL ON FUNCTION public.get_public_class_results(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_class_results(uuid) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
