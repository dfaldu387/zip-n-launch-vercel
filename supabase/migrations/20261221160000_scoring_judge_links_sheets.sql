-- Scoring Portal judge access, Phase 2: the classes shown on a judge's own page.
--
-- The judge opens a private link without logging in, so the page cannot read the show.
-- Instead the show manager's screen saves, on each judge's link row, a small list of THAT
-- judge's classes (class #, association, discipline, division, go, date, sheet key).
-- It is refreshed whenever the manager opens the Scoring Portal or sends the link, so the
-- judge never gets the rest of the show (no fees, bookings, staff or other judges).
--
-- Run in the Supabase SQL editor BEFORE deploying. Safe to run twice.

ALTER TABLE public.scoring_judge_links
  ADD COLUMN IF NOT EXISTS sheets jsonb NOT NULL DEFAULT '[]'::jsonb;

NOTIFY pgrst, 'reload schema';
