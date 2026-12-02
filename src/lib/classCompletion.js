// Schedule & Arena Setup (Step 3) has no pattern grouping: that lives in the Pattern Book only.
// So a class is "complete" there once its divisions are picked and dated.
// Timed and Additional classes (Barrels, Western Pleasure ...) run one by one with no groups,
// so they are complete as soon as their divisions are picked.
import { resolveDivisionDates } from '@/lib/divisionDates';

const EXTRA_GROUPS = ['timed', 'additional'];

export const isScheduleComplete = (disciplines) => {
  const list = (disciplines || []).filter(Boolean);
  if (!list.some((d) => (d.divisionOrder || []).length > 0)) return false;

  // Score-sheet-only classes were already treated as complete.
  if (list.some((d) => d.pattern_type === 'scoresheet_only' || (!d.pattern && d.scoresheet))) return true;

  return list.every((d) => {
    const ids = (d.divisionOrder || []).map((x) => (typeof x === 'string' ? x : x?.id)).filter(Boolean);
    if (EXTRA_GROUPS.includes(d.discipline_group)) return true;
    return ids.every((id) => resolveDivisionDates(d, { id }).length > 0);
  });
};
