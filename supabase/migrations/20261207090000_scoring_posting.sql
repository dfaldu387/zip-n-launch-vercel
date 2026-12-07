-- Scoring Portal: post results to the public Results page.
--
--   scoring_class_results.posted_at   when an admin (or Auto-post) posted this judge's results.
--                                     NULL = not posted. Reopening a class deletes the row, so it is unposted too.
--   scoring_show_settings.auto_post   per show: post a class by itself once every judge has completed it.
--
-- Same access as the other scoring tables: the show owner and admins.

ALTER TABLE public.scoring_class_results
  ADD COLUMN IF NOT EXISTS posted_at timestamptz;

CREATE TABLE IF NOT EXISTS public.scoring_show_settings (
  show_id     text PRIMARY KEY,
  auto_post   boolean NOT NULL DEFAULT false,
  updated_at  timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.scoring_show_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Show owners and admins manage scoring show settings" ON public.scoring_show_settings;
CREATE POLICY "Show owners and admins manage scoring show settings"
  ON public.scoring_show_settings FOR ALL TO authenticated
  USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.projects p
      WHERE p.id::text = scoring_show_settings.show_id AND p.user_id::text = auth.uid()::text
    )
  )
  WITH CHECK (
    public.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.projects p
      WHERE p.id::text = scoring_show_settings.show_id AND p.user_id::text = auth.uid()::text
    )
  );

NOTIFY pgrst, 'reload schema';
