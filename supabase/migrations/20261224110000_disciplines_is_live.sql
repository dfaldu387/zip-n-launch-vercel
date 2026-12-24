-- Discipline Live / Not live (managed by admin). Off = hidden when picking classes; saved shows keep their copy.
ALTER TABLE public.disciplines ADD COLUMN IF NOT EXISTS is_live boolean NOT NULL DEFAULT true;
