-- Maneuvers a class does not use. Names listed here stay in maneuver_names but are hidden from the judge.
ALTER TABLE public.scoring_rules
  ADD COLUMN IF NOT EXISTS maneuver_off jsonb NOT NULL DEFAULT '[]'::jsonb;
