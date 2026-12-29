// Schedule & Arena Setup (Step 3) has no pattern grouping: that lives in the Pattern Book only.
// So a class is "complete" there once its divisions are picked and every one of them is dated,
// whatever kind of class it is. A two-go division needs both dates.
import { resolveDivisionDates } from '@/lib/divisionDates';

export const isScheduleComplete = (disciplines) => {
  const list = (disciplines || []).filter(Boolean);
  if (!list.some((d) => (d.divisionOrder || []).length > 0)) return false;

  return list.every((d) => (d.divisionOrder || [])
    .map((x) => (typeof x === 'string' ? x : x?.id))
    .filter(Boolean)
    .every((id) => {
      const gos = d.divisionGos?.[id];
      if (gos?.hasGo2 && !gos.go2Date) return false;
      return resolveDivisionDates(d, { id }).length > 0;
    }));
};
