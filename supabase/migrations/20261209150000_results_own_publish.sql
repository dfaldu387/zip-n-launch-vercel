-- Results get their OWN Draft / Published switch (project_data.publicPage.resultsPublished),
-- set at the top of Results Entry and shown on the Event page status card.
--
--   resultsPublished = true   -> public results are open
--   resultsPublished = false  -> public results are closed, even if the show is Published
--   not set (older shows)     -> old rule: show status Published/Final/Publication,
--                                or moduleStatuses.results = 'published'
--
-- Every public results function (class results, score sheet photos, score sheet files)
-- already asks show_results_published(), so changing this one function changes them all.
-- Signed-in show owners and admins still see results before publishing (preview).
--
-- Run this in the Supabase SQL editor BEFORE deploying. Safe to run twice.

CREATE OR REPLACE FUNCTION public.show_results_published(p_project_id text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT COALESCE(bool_or(
        CASE p.project_data->'publicPage'->>'resultsPublished'
            WHEN 'true'  THEN true
            WHEN 'false' THEN false
            ELSE lower(COALESCE(p.status, '')) IN ('published', 'final', 'publication')
                 OR p.project_data->'moduleStatuses'->>'results' = 'published'
        END
    ), false)
    FROM public.projects p
    WHERE p_project_id IS NOT NULL
      AND p.id::text = p_project_id;
$$;

REVOKE ALL ON FUNCTION public.show_results_published(text) FROM PUBLIC;

NOTIFY pgrst, 'reload schema';
