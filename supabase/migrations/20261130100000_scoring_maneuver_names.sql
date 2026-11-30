-- Live Scoring classes (Notes, Scores/Penalties) have no pattern, so the admin types the
-- maneuvers to judge in Scoring Manager.
--
--   scoring_rules.maneuver_names     ["Walk Left", "Jog Right", ...] in judging order
--   scoring_entries.maneuver_notes   {"0": "note for maneuver 1", "2": "..."} keyed by maneuver position

ALTER TABLE public.scoring_rules
  ADD COLUMN IF NOT EXISTS maneuver_names jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE public.scoring_entries
  ADD COLUMN IF NOT EXISTS maneuver_notes jsonb NOT NULL DEFAULT '{}'::jsonb;

NOTIFY pgrst, 'reload schema';
