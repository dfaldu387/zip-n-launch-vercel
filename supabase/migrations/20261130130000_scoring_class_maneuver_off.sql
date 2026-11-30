-- Per-class maneuver switches (Scoring Portal). NULL = follow the discipline's maneuver_off.
ALTER TABLE public.scoring_class_settings
  ADD COLUMN IF NOT EXISTS maneuver_off jsonb;

NOTIFY pgrst, 'reload schema';
