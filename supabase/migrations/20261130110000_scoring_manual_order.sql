-- Manual tiebreaker: when exhibitors are tied, the judge sets their order by hand.
--
--   scoring_class_settings.manual_order   ["entry-id-1", "entry-id-2", ...]
--   The position in this list decides the order between horses that are still tied.

ALTER TABLE public.scoring_class_settings
  ADD COLUMN IF NOT EXISTS manual_order jsonb NOT NULL DEFAULT '[]'::jsonb;

NOTIFY pgrst, 'reload schema';
