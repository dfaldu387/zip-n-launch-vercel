-- Runoff (second ride) time for tied exhibitors on the "Live Scoring by Time" sheet.
-- The first-run time is kept; the runoff only breaks a tie.
ALTER TABLE public.scoring_entries
  ADD COLUMN IF NOT EXISTS runoff_seconds numeric;
