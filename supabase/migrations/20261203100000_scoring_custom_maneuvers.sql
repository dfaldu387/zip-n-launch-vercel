-- Custom pattern classes (Scoring Portal): the judge's maneuver columns are numbers 1-12,
-- with optional wording and hidden numbers. NULL = all 12 numbers, no wording.
--   { "labels": ["Walk to cone", "", ...], "off": [9, 10, 11, 12] }
ALTER TABLE public.scoring_class_settings
  ADD COLUMN IF NOT EXISTS custom_maneuvers jsonb;

NOTIFY pgrst, 'reload schema';
