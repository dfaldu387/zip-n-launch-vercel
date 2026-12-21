-- Scoring Portal judge access, Phase 1 (Robert 2026-12-21).
--
-- One row = one judge of one show who gets a private link by email (no login).
-- The judge page (Phase 2) will accept the link, check the secret, and show only
-- that judge's score sheets.
--
--   judge_name  the judge's name exactly as it is on the show (score sheets use it)
--   email       where the link was sent
--   secret      random text inside the link; a new one is made on every Send / Resend,
--               so an older link stops working
--   is_active   false = "Turn off": the link stops working
--
-- Only people who may work with results for the show (owner, Full Admin, Section Admin
-- with Results or Patterns & Scoresheets, site admin) can see or change these rows.
-- Needs public.can_post_show_results() from 20261210110000_show_admins_post_results.sql.
-- Run in the Supabase SQL editor BEFORE deploying. Safe to run twice.

CREATE TABLE IF NOT EXISTS public.scoring_judge_links (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  show_id     text NOT NULL,
  judge_name  text NOT NULL,
  email       text NOT NULL,
  secret      text NOT NULL DEFAULT replace(gen_random_uuid()::text, '-', ''),
  is_active   boolean NOT NULL DEFAULT true,
  sent_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT scoring_judge_links_judge_key UNIQUE (show_id, judge_name)
);

CREATE INDEX IF NOT EXISTS scoring_judge_links_show_idx ON public.scoring_judge_links (show_id);

ALTER TABLE public.scoring_judge_links ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Show managers manage judge links" ON public.scoring_judge_links;
CREATE POLICY "Show managers manage judge links"
  ON public.scoring_judge_links FOR ALL TO authenticated
  USING (public.is_admin() OR public.can_post_show_results(show_id))
  WITH CHECK (public.is_admin() OR public.can_post_show_results(show_id));

NOTIFY pgrst, 'reload schema';
