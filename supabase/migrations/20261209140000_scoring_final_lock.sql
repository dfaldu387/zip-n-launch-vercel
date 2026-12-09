-- Mark Final freezes a class in the database, not only on the screens.
--
-- scoring_locked_sheets lists the judge lines (show + sheet key) of every class marked Final.
-- Results Entry adds the lines on Mark Final and removes them on Reopen.
-- While a line is listed, scoring_class_results and scoring_entries refuse to insert, change
-- or delete its scores. Changing only the posting columns (posted_at, public_sheet) stays allowed,
-- so Post / Unpost and the public copy keep working on a Final class.
--
-- Run this in the Supabase SQL editor BEFORE deploying. Safe to run twice.

CREATE TABLE IF NOT EXISTS public.scoring_locked_sheets (
  show_id    text NOT NULL,
  sheet_key  text NOT NULL,
  locked_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (show_id, sheet_key)
);

ALTER TABLE public.scoring_locked_sheets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Show owners and admins manage scoring locks" ON public.scoring_locked_sheets;
CREATE POLICY "Show owners and admins manage scoring locks"
  ON public.scoring_locked_sheets FOR ALL TO authenticated
  USING (
    public.is_admin()
    OR EXISTS (SELECT 1 FROM public.projects p WHERE p.id::text = scoring_locked_sheets.show_id AND p.user_id::text = auth.uid()::text)
  )
  WITH CHECK (
    public.is_admin()
    OR EXISTS (SELECT 1 FROM public.projects p WHERE p.id::text = scoring_locked_sheets.show_id AND p.user_id::text = auth.uid()::text)
  );

CREATE OR REPLACE FUNCTION public.scoring_sheet_is_locked(p_show text, p_key text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM public.scoring_locked_sheets WHERE show_id = p_show AND sheet_key = p_key);
$$;

-- Final lock on the saved class results of one judge.
CREATE OR REPLACE FUNCTION public.scoring_class_results_final_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_show text := COALESCE(NEW.show_id, OLD.show_id);
  v_key  text := COALESCE(NEW.sheet_key, OLD.sheet_key);
BEGIN
  IF public.scoring_sheet_is_locked(v_show, v_key) THEN
    -- Posting columns only: allowed.
    IF TG_OP = 'UPDATE'
       AND NEW.show_id = OLD.show_id AND NEW.sheet_key = OLD.sheet_key
       AND NEW.results IS NOT DISTINCT FROM OLD.results
       AND NEW.completed_at IS NOT DISTINCT FROM OLD.completed_at THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'This class is Final. Reopen it in Results Entry to make changes.';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS scoring_class_results_final_guard ON public.scoring_class_results;
CREATE TRIGGER scoring_class_results_final_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.scoring_class_results
  FOR EACH ROW EXECUTE FUNCTION public.scoring_class_results_final_guard();

-- Final lock on the live scores of one judge.
CREATE OR REPLACE FUNCTION public.scoring_entries_final_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_show text := COALESCE(NEW.show_id, OLD.show_id);
  v_key  text := COALESCE(NEW.sheet_key, OLD.sheet_key);
BEGIN
  IF public.scoring_sheet_is_locked(v_show, v_key) THEN
    RAISE EXCEPTION 'This class is Final. Reopen it in Results Entry to make changes.';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS scoring_entries_final_guard ON public.scoring_entries;
CREATE TRIGGER scoring_entries_final_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.scoring_entries
  FOR EACH ROW EXECUTE FUNCTION public.scoring_entries_final_guard();

NOTIFY pgrst, 'reload schema';
