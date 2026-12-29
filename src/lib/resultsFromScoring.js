// Entry Results <-> Scoring Portal. Pure helpers, tested in resultsFromScoring.test.js.
import { v4 as uuidv4 } from 'uuid';
import { getScheduledClasses } from '@/lib/resultsUtils';
import { getAllClassItems, parseDivisionId } from '@/lib/showBillUtils';
import { judgeTitle } from '@/lib/classSheetRows';
import { classIdOf } from '@/lib/scoringSubTypes';

const norm = (v) => String(v || '').trim().toLowerCase();
const stripCustom = (v) => (String(v || '').startsWith('custom-') ? String(v).slice(7) : String(v || ''));
// The Scoring Portal shows "Open All Aged"; the schedule keeps "Open - Open All Aged".
const shortName = (v) => { const i = String(v).indexOf(' - '); return i === -1 ? String(v) : String(v).slice(i + 3); };

/**
 * The scheduled class (itemId) that one Scoring Portal row belongs to, or null.
 * Matches discipline + division (full or short name), then association, then Go 1 / Go 2.
 */
export const findItemIdForRow = (projectData, row, scheduled = getScheduledClasses(projectData)) => {
  if (!row?.disciplineName || !row?.divisionName || scheduled.length === 0) return null;
  const want = norm(row.divisionName);
  let cands = getAllClassItems(projectData).filter((ci) => {
    if (norm(ci.disciplineName) !== norm(row.disciplineName)) return false;
    const div = norm(stripCustom(parseDivisionId(ci.divisionId).divisionName));
    return div === want || norm(shortName(div)) === want;
  });
  // Pure Bred and Half-Bred share names: keep to the row's sub-type and off the other one's boxes.
  const others = new Set();
  if (row.subType) {
    const own = cands.filter((ci) => ci.discipline?.sub_association_type === row.subType);
    if (own.length > 0) {
      cands.filter((ci) => !own.includes(ci)).forEach((ci) => others.add(ci.id));
      cands = own;
    }
  }
  // A two-go class has one schedule item per go: keep to this row's go.
  if (row.goNumber) {
    const sameGo = cands.filter((ci) => ci.goNumber === row.goNumber);
    if (sameGo.length > 0) {
      cands.filter((ci) => !sameGo.includes(ci)).forEach((ci) => others.add(ci.id));
      cands = sameGo;
    }
  }
  const assoc = norm(row.associationId);
  const sameAssoc = cands.filter((ci) => norm(ci.assocId) === assoc);
  if (assoc && sameAssoc.length > 0) cands = sameAssoc;
  // A schedule box may list plain division ids or "disciplineId::divisionId".
  const ids = new Set(cands.flatMap((ci) => (ci.goNumber === 2 ? [ci.id] : [ci.divisionId, ci.id])));
  // A box made with "Add Second Go" lists the first go's id and is marked as second.
  const firstGoIds = new Set(row.goNumber === 2 ? [...ids].map((d) => String(d).replace(/::go2$/, '')) : []);
  let items = scheduled.filter((sc) => sc.classes?.some((d) => ids.has(d) || (sc.isSecondGo && firstGoIds.has(d))));
  // Last resort: the class name on the schedule starts with the discipline and ends with the division.
  if (items.length === 0) {
    const disc = norm(row.disciplineName);
    items = scheduled.filter((sc) => {
      if (sc.classes?.some((d) => others.has(d))) return false;
      const n = norm(sc.className);
      return n.startsWith(disc) && (n.endsWith(want) || n.endsWith(norm(shortName(want))));
    });
  }
  if (items.length > 1) {
    const wantSecond = row.goNumber === 2;
    const byGo = items.filter((sc) => !!sc.isSecondGo === wantSecond);
    if (byGo.length > 0) items = byGo;
  }
  return items[0]?.itemId || null;
};

/**
 * Give every Scoring Portal row its Schedule class number and sort rows in Schedule order
 * (day, arena, position in the Schedule Layout). Rows with no scheduled class go last,
 * in their old order. The Schedule is the only source of class numbers.
 * Returns the same rows plus { classNumber, scheduleItemId } (null when not scheduled).
 */
export const orderBySchedule = (projectData, rows) => {
  const list = rows || [];
  const scheduled = getScheduledClasses(projectData);
  if (scheduled.length === 0) return list.map((r) => ({ ...r, classNumber: null, scheduleItemId: null }));
  const position = new Map(scheduled.map((sc, i) => [sc.itemId, i]));
  const byItem = new Map(scheduled.map((sc) => [sc.itemId, sc]));
  const cache = new Map(); // one lookup per class, not per judge
  const withInfo = list.map((r, idx) => {
    const ck = classIdOf(r);
    if (!cache.has(ck)) cache.set(ck, findItemIdForRow(projectData, r, scheduled));
    const itemId = cache.get(ck);
    return { ...r, classNumber: itemId ? byItem.get(itemId)?.classNumber ?? null : null, scheduleItemId: itemId || null, _pos: itemId ? position.get(itemId) : Infinity, _idx: idx };
  });
  withInfo.sort((a, b) => (a._pos === b._pos ? a._idx - b._idx : a._pos - b._pos));
  return withInfo.map(({ _pos, _idx, ...r }) => r);
};

/**
 * Which completed Scoring Portal sheets belong to which scheduled class.
 * Returns { [itemId]: [{ key, judgeName, title, results, completedAt }] } (judges in A, B, C order).
 * scoringRows = rows from useShowScoringClasses, completedByKey = { sheet_key: { results, completed_at } }.
 */
export const judgesByClass = (projectData, scoringRows, completedByKey) => {
  const out = {};
  const scheduled = getScheduledClasses(projectData);
  const letterIndex = new Map(); // class key -> how many judges seen so far (for A, B, C)
  (scoringRows || []).forEach((r) => {
    const ck = classIdOf(r);
    const idx = letterIndex.get(ck) || 0;
    letterIndex.set(ck, idx + 1);
    const done = completedByKey?.[r.key];
    if (!done) return;
    const itemId = findItemIdForRow(projectData, r, scheduled);
    if (!itemId) return;
    if (!out[itemId]) out[itemId] = [];
    out[itemId].push({
      key: r.key,
      judgeName: r.judgeName || '',
      title: `${judgeTitle(idx, r.judgeName)}${r.isTiebreaker ? ' (Tiebreaker)' : ''}`,
      results: done.results || [],
      completedAt: done.completed_at || null,
    });
  });
  return out;
};

// What the Entry Results "Scored / Timed / Placed" choice should be for these placings.
export const scoringTypeOf = (results) => {
  if ((results || []).some((x) => x.status === 'timed')) return 'timed';
  if ((results || []).some((x) => x.total !== null && x.total !== undefined && x.status !== 'no_time')) return 'scored';
  return 'placed';
};

/** Entry Results rows from one judge's saved placings. Rider and horse names stay blank to type in. */
export const entriesFromJudge = (results) => (results || []).map((x, i) => ({
  id: uuidv4(),
  placing: x.placing || i + 1,
  riderName: '',
  horseName: '',
  score: x.status === 'timed' || x.total === null || x.total === undefined ? null : x.total,
  time: x.status === 'timed' ? x.total : null,
  backNumber: String(x.back_number ?? ''),
  notes: x.notes || '',
  fromScoring: true,
}));

/** True when a class already holds typed-in results, so a pull must not overwrite them. */
export const hasTypedResults = (result) =>
  (result?.entries || []).some((e) => e.riderName?.trim() || e.horseName?.trim() || (e.backNumber?.trim() && !e.fromScoring));

/** The class result after pulling one judge's placings in. */
export const applyJudge = (result, judge) => ({
  ...result,
  scoringType: scoringTypeOf(judge.results),
  entries: entriesFromJudge(judge.results),
  status: result?.status === 'final' ? 'final' : 'in-progress',
  sourceJudge: { key: judge.key, title: judge.title },
  updatedAt: new Date().toISOString(),
});
