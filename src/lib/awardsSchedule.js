// Awards: tie every class to its Schedule box, so it gets the Schedule's class number,
// sorts in Schedule order, and can read its winners from that box's Results.
// Saved awards keep their old keys (cls.id); only extra fields are added here.
import { getScheduledClasses } from '@/lib/resultsUtils';
import { findItemIdForRow } from '@/lib/resultsFromScoring';
import { parseDivisionId } from '@/lib/showBillUtils';

const stripCustom = (v) => (String(v || '').startsWith('custom-') ? String(v).slice(7) : String(v || ''));

/**
 * classes: [{ id, name, discipline, source, ... }] as built by the Awards page.
 * Returns the same classes plus { classNumber, itemId }, sorted by Schedule order
 * (day, arena, position). Classes with no Schedule box go last in their old order.
 */
export const attachSchedule = (pd, classes) => {
  const list = classes || [];
  const scheduled = getScheduledClasses(pd);
  if (scheduled.length === 0) return list.map((c) => ({ classNumber: null, itemId: null, ...c, key: c.key ?? c.id }));

  const byItem = new Map(scheduled.map((sc, i) => [sc.itemId, { sc, pos: i }]));
  const withInfo = list.map((c, idx) => {
    let itemId = null;
    if (c.source === 'showBill' && byItem.has(c.id)) {
      itemId = c.id; // the class already IS a Schedule box
    } else {
      const parsed = parseDivisionId(c.id);
      itemId = findItemIdForRow(pd, {
        disciplineName: c.discipline,
        divisionName: stripCustom(parsed.divisionName),
        associationId: parsed.assocId,
        goNumber: null,
      }, scheduled);
    }
    const hit = itemId ? byItem.get(itemId) : null;
    return {
      ...c,
      key: c.key ?? c.id,
      itemId: hit ? itemId : null,
      classNumber: hit ? hit.sc.classNumber ?? null : (c.classNumber ?? null),
      _pos: hit ? hit.pos : Infinity,
      _idx: idx,
    };
  });
  withInfo.sort((a, b) => (a._pos === b._pos ? a._idx - b._idx : a._pos - b._pos));
  return withInfo.map(({ _pos, _idx, ...c }) => c);
};

/**
 * Awards used to be saved under the division id alone, so "Amateur" in Showmanship and in
 * Western Riding shared ONE set. Awards now live under discipline + division (cls.key).
 *
 * Old awards are COPIED to every class that used the old key, never deleted by guessing:
 *  - a new key already saved wins;
 *  - an old key used by several classes copies the ribbons but clears the winners (we cannot
 *    know which class the winner belonged to; Populate Winners refills them from Results);
 *  - an old key no class uses any more is kept as it is.
 */
export const migrateClassAwards = (saved, classes) => {
  const old = saved || {};
  const list = classes || [];
  const usedBy = {};
  list.forEach((c) => { if (c.key !== c.id) usedBy[c.id] = (usedBy[c.id] || 0) + 1; });

  const next = {};
  const consumed = new Set();
  list.forEach((c) => {
    if (old[c.key] !== undefined) { next[c.key] = old[c.key]; return; }
    if (c.key !== c.id && Array.isArray(old[c.id]) && old[c.id].length > 0) {
      const shared = usedBy[c.id] > 1;
      next[c.key] = old[c.id].map((a, i) => ({ ...a, id: shared ? `${a.id}-${c.key}-${i}` : a.id, winner: shared ? '' : a.winner || '' }));
      consumed.add(c.id);
    }
  });
  Object.keys(old).forEach((k) => { if (!consumed.has(k) && next[k] === undefined) next[k] = old[k]; });
  return next;
};

/**
 * The saved Results of the class, or null. Results are keyed by Schedule box (itemId);
 * the old name / id match stays as a fallback so nothing that worked before breaks.
 */
export const resultForClass = (classResults, cls) => {
  if (!classResults || !cls) return null;
  if (cls.itemId && classResults[cls.itemId]) return classResults[cls.itemId];
  if (classResults[cls.id]) return classResults[cls.id];
  return Object.values(classResults).find((r) => r?.className && r.className === cls.name) || null;
};
