// Schedule Layout: warn when a class box sits on a day the class is not dated for.
// The layout is the planner's manual order, so this only WARNS; it never moves a box.
import { resolveDivisionDates } from '@/lib/divisionDates';

/**
 * Classes of one box whose own date(s) do not include the day the box is on.
 * A class with no date is never flagged. Returns [{ name, dates }].
 */
export const classesOffDay = (classDetails, dayDate) => {
  if (!dayDate) return [];
  const off = [];
  (classDetails || []).forEach((cls) => {
    const dates = resolveDivisionDates(cls.discipline, { id: cls.divisionId, goNumber: cls.goNumber });
    if (dates.length > 0 && !dates.includes(dayDate)) off.push({ name: cls.name, dates });
  });
  return off;
};

/** "2026-12-06" -> "Sun, Dec 6" without a timezone shift. */
export const shortDay = (iso) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || '');
  if (!m) return iso || '';
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
    .toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
};
