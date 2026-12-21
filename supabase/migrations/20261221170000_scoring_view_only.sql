-- Scoring Portal view-only access (Robert 2026-12-21, "they would not have the ability to
-- change anything").
--
-- In Manage Access a Section Admin can be marked "View only in the Scoring Portal". That is
-- saved on the person's entry in projects.admins as  "viewOnly": true  (no table change).
-- A view-only person can READ every scoring table of the show but cannot insert, change or
-- delete anything in them, and cannot see or change the judges' private links.
--
--   can_post_show_results()  unchanged: may look at the show's scoring (view-only included)
--   can_score_show()         NEW: may change it (the same, but never a view-only entry)
--
-- The owner, Full Admins and site admins are never view-only. Other things that already use
-- can_post_show_results (Results Entry, the public results function) are not touched.
--
-- Needs: 20261210110000, 20261210120000 (can_post_show_results), 20261221150000 (judge links).
-- Run in the Supabase SQL editor BEFORE deploying. Safe to run twice.

CREATE OR REPLACE FUNCTION public.can_score_show(p_show text)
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
                            AND COALESCE(a->>'viewOnly', 'false') <> 'true'
                            AND (
                                  COALESCE(a->>'role', 'full_admin') = 'full_admin'
                               OR (jsonb_typeof(a->'sections') = 'array'
                                   AND (a->'sections') ?| ARRAY['results', 'patternsScoresheets', 'scoringPortal'])
                                )
                        )
                  )
            )
        ELSE false
    END;
$$;

GRANT EXECUTE ON FUNCTION public.can_score_show(text) TO authenticated;

-- ── The five scoring tables: everyone who may see can read, only scorers can change ──────────
-- scoring_entries
DROP POLICY IF EXISTS "Show admins manage scoring entries" ON public.scoring_entries;
DROP POLICY IF EXISTS "Show admins read scoring entries" ON public.scoring_entries;
DROP POLICY IF EXISTS "Show scorers change scoring entries" ON public.scoring_entries;
CREATE POLICY "Show admins read scoring entries" ON public.scoring_entries
  FOR SELECT TO authenticated USING (public.can_post_show_results(show_id));
CREATE POLICY "Show scorers change scoring entries" ON public.scoring_entries
  FOR ALL TO authenticated USING (public.can_score_show(show_id)) WITH CHECK (public.can_score_show(show_id));

-- scoring_class_results
DROP POLICY IF EXISTS "Show admins manage scoring class results" ON public.scoring_class_results;
DROP POLICY IF EXISTS "Show admins read scoring class results" ON public.scoring_class_results;
DROP POLICY IF EXISTS "Show scorers change scoring class results" ON public.scoring_class_results;
CREATE POLICY "Show admins read scoring class results" ON public.scoring_class_results
  FOR SELECT TO authenticated USING (public.can_post_show_results(show_id));
CREATE POLICY "Show scorers change scoring class results" ON public.scoring_class_results
  FOR ALL TO authenticated USING (public.can_score_show(show_id)) WITH CHECK (public.can_score_show(show_id));

-- scoring_class_settings
DROP POLICY IF EXISTS "Show admins manage scoring class settings" ON public.scoring_class_settings;
DROP POLICY IF EXISTS "Show admins read scoring class settings" ON public.scoring_class_settings;
DROP POLICY IF EXISTS "Show scorers change scoring class settings" ON public.scoring_class_settings;
CREATE POLICY "Show admins read scoring class settings" ON public.scoring_class_settings
  FOR SELECT TO authenticated USING (public.can_post_show_results(show_id));
CREATE POLICY "Show scorers change scoring class settings" ON public.scoring_class_settings
  FOR ALL TO authenticated USING (public.can_score_show(show_id)) WITH CHECK (public.can_score_show(show_id));

-- scoring_show_settings
DROP POLICY IF EXISTS "Show admins manage scoring show settings" ON public.scoring_show_settings;
DROP POLICY IF EXISTS "Show admins read scoring show settings" ON public.scoring_show_settings;
DROP POLICY IF EXISTS "Show scorers change scoring show settings" ON public.scoring_show_settings;
CREATE POLICY "Show admins read scoring show settings" ON public.scoring_show_settings
  FOR SELECT TO authenticated USING (public.can_post_show_results(show_id));
CREATE POLICY "Show scorers change scoring show settings" ON public.scoring_show_settings
  FOR ALL TO authenticated USING (public.can_score_show(show_id)) WITH CHECK (public.can_score_show(show_id));

-- scoring_locked_sheets (Final lock)
DROP POLICY IF EXISTS "Show admins manage scoring locks" ON public.scoring_locked_sheets;
DROP POLICY IF EXISTS "Show admins read scoring locks" ON public.scoring_locked_sheets;
DROP POLICY IF EXISTS "Show scorers change scoring locks" ON public.scoring_locked_sheets;
CREATE POLICY "Show admins read scoring locks" ON public.scoring_locked_sheets
  FOR SELECT TO authenticated USING (public.can_post_show_results(show_id));
CREATE POLICY "Show scorers change scoring locks" ON public.scoring_locked_sheets
  FOR ALL TO authenticated USING (public.can_score_show(show_id)) WITH CHECK (public.can_score_show(show_id));

-- Judges' private links hold secrets: a view-only person must not read or change them.
DROP POLICY IF EXISTS "Show managers manage judge links" ON public.scoring_judge_links;
CREATE POLICY "Show managers manage judge links"
  ON public.scoring_judge_links FOR ALL TO authenticated
  USING (public.is_admin() OR public.can_score_show(show_id))
  WITH CHECK (public.is_admin() OR public.can_score_show(show_id));

NOTIFY pgrst, 'reload schema';
