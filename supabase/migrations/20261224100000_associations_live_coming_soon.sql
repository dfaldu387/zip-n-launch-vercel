-- Association Live / Not live and Coming Soon switches (managed by admin)
ALTER TABLE public.associations ADD COLUMN IF NOT EXISTS is_live boolean NOT NULL DEFAULT true;
ALTER TABLE public.associations ADD COLUMN IF NOT EXISTS coming_soon boolean;

-- Keep today's look: the old hardcoded "ready" list has no badge, all others do
UPDATE public.associations
SET coming_soon = NOT (lower(id) IN ('aqha','apha','nsba','phba','4-h','open-show'))
WHERE coming_soon IS NULL;
