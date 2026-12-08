-- Public Results page: posted classes from the Scoring Portal.
--
--   scoring_class_results.public_sheet  the copy of one judge's sheet the public may see
--                                       (no judge notes). Written when a class is posted.
--   get_public_class_results(show)      the only public way to read it.
--
-- A class is returned only when it is posted, every one of its judges is posted, and the
-- show is published. The show owner and admins also see it before publishing (preview).

ALTER TABLE public.scoring_class_results
  ADD COLUMN IF NOT EXISTS public_sheet jsonb;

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
        v_staff := public.is_admin() OR EXISTS (
            SELECT 1 FROM public.projects p
            WHERE p.id = p_project_id AND p.user_id::text = auth.uid()::text
        );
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
