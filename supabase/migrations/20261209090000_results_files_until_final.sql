-- Score sheet photos and files stay hidden until the class is marked Final.
--
-- 1. QR photos: a "public_ok" flag on each QR record. Every photo that exists today is
--    set to approved, so nothing disappears from shows already running. New records
--    start as not approved; Mark Final (or Post) in the app switches the flag on,
--    and Reopen (or Unpost) switches it off.
-- 2. The two public functions hide a photo that is not approved (the show's own people still see it).
-- 3. Files uploaded in Results Entry (private bucket) open for the public only when their
--    class is Final and the show is published.
--
-- Run this in the Supabase SQL editor BEFORE deploying. Safe to run twice.

-- ── 1. The flag ─────────────────────────────────────────────────────────────
-- Added as "true" so every existing row is approved, then the default is switched to "false".
ALTER TABLE public.score_sheet_qr_codes
    ADD COLUMN IF NOT EXISTS public_ok boolean NOT NULL DEFAULT true;
ALTER TABLE public.score_sheet_qr_codes
    ALTER COLUMN public_ok SET DEFAULT false;

-- ── 2a. One QR record ───────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.get_score_sheet_qr(p_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_row       public.score_sheet_qr_codes%ROWTYPE;
    v_out       jsonb;
    v_published boolean;
    v_staff     boolean := false;
BEGIN
    IF p_id IS NULL THEN
        RETURN NULL;
    END IF;

    SELECT * INTO v_row FROM public.score_sheet_qr_codes WHERE id = p_id;
    IF NOT FOUND THEN
        RETURN NULL;
    END IF;

    v_out := to_jsonb(v_row) - 'posted_by' - 'posted_by_email';

    v_published := public.show_results_published(v_row.project_id::text);

    IF auth.uid() IS NOT NULL THEN
        v_staff := v_row.project_id IS NULL OR public.can_manage_show(v_row.project_id::text);
    END IF;

    -- The completed-sheet fields (including the path a signed link is made from) go out
    -- only when the show is published (or the caller is signed in) AND the photo is
    -- approved (or the caller manages the show).
    IF NOT (v_published OR auth.uid() IS NOT NULL)
       OR NOT (v_row.public_ok OR v_staff) THEN
        v_out := v_out - 'posted_sheet_url' - 'posted_sheet_path' - 'posted_at' - 'posted_by_name';
    END IF;

    RETURN v_out;
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_score_sheet_qr(uuid) TO anon, authenticated;

-- ── 2b. The posted photos of one show ───────────────────────────────────────
CREATE OR REPLACE FUNCTION public.list_posted_score_sheets(p_project_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_name      text;
    v_published boolean;
    v_staff     boolean := false;
    v_sheets    jsonb;
BEGIN
    IF p_project_id IS NULL THEN
        RETURN NULL;
    END IF;

    SELECT p.project_name INTO v_name
      FROM public.projects p
     WHERE p.id = p_project_id;

    IF v_name IS NULL THEN
        RETURN NULL;
    END IF;

    v_published := public.show_results_published(p_project_id::text);

    IF NOT (v_published OR auth.uid() IS NOT NULL) THEN
        RETURN jsonb_build_object('published', false, 'sheets', '[]'::jsonb);
    END IF;

    IF auth.uid() IS NOT NULL THEN
        v_staff := public.can_manage_show(p_project_id::text);
    END IF;

    SELECT COALESCE(jsonb_agg(s ORDER BY s->>'class_name', s->>'division'), '[]'::jsonb)
      INTO v_sheets
      FROM (
        SELECT jsonb_build_object(
                   'id',                q.id,
                   'class_name',        q.class_name,
                   'division',          q.division,
                   'judge_name',        q.judge_name,
                   'show_date',         q.show_date,
                   'posted_sheet_url',  q.posted_sheet_url,
                   'posted_sheet_path', q.posted_sheet_path,
                   'posted_at',         q.posted_at,
                   'posted_by_name',    q.posted_by_name,
                   'public_ok',         q.public_ok
               ) AS s
        FROM public.score_sheet_qr_codes q
        WHERE (q.posted_sheet_url IS NOT NULL OR q.posted_sheet_path IS NOT NULL)
          AND q.project_id::text = p_project_id::text
          AND (q.public_ok OR v_staff)
      ) byproject;

    IF jsonb_array_length(v_sheets) = 0 THEN
        SELECT COALESCE(jsonb_agg(s ORDER BY s->>'class_name', s->>'division'), '[]'::jsonb)
          INTO v_sheets
          FROM (
            SELECT jsonb_build_object(
                       'id',                q.id,
                       'class_name',        q.class_name,
                       'division',          q.division,
                       'judge_name',        q.judge_name,
                       'show_date',         q.show_date,
                       'posted_sheet_url',  q.posted_sheet_url,
                       'posted_sheet_path', q.posted_sheet_path,
                       'posted_at',         q.posted_at,
                       'posted_by_name',    q.posted_by_name,
                       'public_ok',         q.public_ok
                   ) AS s
            FROM public.score_sheet_qr_codes q
            WHERE (q.posted_sheet_url IS NOT NULL OR q.posted_sheet_path IS NOT NULL)
              AND q.show_name = v_name
              AND (q.public_ok OR v_staff)
          ) byname;
    END IF;

    RETURN jsonb_build_object('published', v_published, 'sheets', v_sheets);
END;
$$;

GRANT EXECUTE ON FUNCTION public.list_posted_score_sheets(uuid) TO anon, authenticated;

-- ── 3. Files uploaded in Results Entry ──────────────────────────────────────
-- A file is stored as <user id>/<show id>/results-score-sheets/<uuid>.<ext> and listed in the
-- show's results (project_data.results.classResults.<class>.scoreSheets). It is public only
-- when the show is published and the class that lists it is Final.
CREATE OR REPLACE FUNCTION public.results_file_is_public(p_name text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT COALESCE(bool_or(
               jsonb_path_exists(
                   p.project_data,
                   '$.results.classResults.* ? (@.status == "final").scoreSheets[*] ? (@.path == $p)',
                   jsonb_build_object('p', p_name)
               )
           ), false)
    FROM public.projects p
    WHERE p_name IS NOT NULL
      AND p.id::text = split_part(p_name, '/', 2)
      AND public.show_results_published(p.id::text);
$$;

REVOKE ALL ON FUNCTION public.results_file_is_public(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.results_file_is_public(text) TO anon, authenticated;

-- The signed-in policies stay as they are. Signed-out visitors may now ask for a link
-- to a file that passes the check above, and to nothing else in the bucket.
DROP POLICY IF EXISTS "results-score-sheets public final read" ON storage.objects;
CREATE POLICY "results-score-sheets public final read"
  ON storage.objects FOR SELECT TO anon
  USING (bucket_id = 'results-score-sheets' AND public.results_file_is_public(name));
