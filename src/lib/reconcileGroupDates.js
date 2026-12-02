// A pattern group holds classes of ONE day. When a class day changes (the Schedule
// moves a class, or someone assigns a new date), a group can end up with mixed days,
// e.g. "Group 1 — Dec 5" holding classes on Dec 5, Dec 6 and Dec 7.
//
// reconcileGroupDates() fixes that: the group keeps its main day (the day most of its
// classes have; on a tie, the earliest), classes on another day leave the group and
// return to the Ungrouped list, and an auto-made name ("Group 1 — Dec 5") follows
// the group's day. Names a person typed are never changed.
import { resolveDivisionDate } from '@/lib/divisionDates';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const AUTO_NAME = /^(Group \d+) — [A-Z][a-z]{2} \d{1,2}$/;

const shortDate = (iso) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || '');
  return m ? `${MONTHS[Number(m[2]) - 1]} ${Number(m[3])}` : null;
};

const mainDate = (dates) => {
  const counts = new Map();
  dates.forEach((d) => counts.set(d, (counts.get(d) || 0) + 1));
  let best = null;
  counts.forEach((n, d) => {
    if (best === null || n > best.n || (n === best.n && d < best.d)) best = { d, n };
  });
  return best ? best.d : null;
};

/**
 * @param {object} discipline  a discipline with patternGroups, divisionGos, divisionDates
 * @returns {{ discipline: object, moved: number }}  `discipline` is the same object when nothing changed
 */
export const reconcileGroupDates = (discipline) => {
  const groups = discipline?.patternGroups;
  if (!Array.isArray(groups) || groups.length === 0) return { discipline, moved: 0 };

  let moved = 0;
  let changed = false;
  const nextGroups = [];

  groups.forEach((group) => {
    const divisions = group?.divisions || [];
    const dated = divisions.map((div) => ({ div, date: resolveDivisionDate(discipline, div) }));
    const anchor = mainDate(dated.map((x) => x.date).filter(Boolean));
    if (!anchor) { nextGroups.push(group); return; }

    const keep = dated.filter((x) => !x.date || x.date === anchor).map((x) => x.div);
    let next = group;
    if (keep.length !== divisions.length) {
      moved += divisions.length - keep.length;
      next = { ...group, divisions: keep };
      changed = true;
    }
    const nameMatch = AUTO_NAME.exec(next.name || '');
    const wanted = shortDate(anchor);
    if (nameMatch && wanted && next.name !== `${nameMatch[1]} — ${wanted}`) {
      next = { ...next, name: `${nameMatch[1]} — ${wanted}` };
      changed = true;
    }
    nextGroups.push(next);
  });

  if (!changed) return { discipline, moved: 0 };
  // A group always keeps the classes on its main day, so none becomes empty here.
  return { discipline: { ...discipline, patternGroups: nextGroups }, moved };
};
