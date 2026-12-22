-- Scoring Portal: remember when each horse's run started and ended (admin reference only,
-- never shown on the public Results page). started_at = the first score or penalty entered,
-- finished_at = when the judge pressed Done.

ALTER TABLE public.scoring_entries
  ADD COLUMN IF NOT EXISTS started_at timestamptz,
  ADD COLUMN IF NOT EXISTS finished_at timestamptz;

NOTIFY pgrst, 'reload schema';
