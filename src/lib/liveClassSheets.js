// Real-time judging (admin only): build one sheet per judge from the horses scored SO FAR,
// before any judge has completed the class. Same sheet shape the class score sheet tables use.
import { sheetForJudge } from '@/lib/classSheetData';
import { buildPlacings, DEFAULT_RULES } from '@/lib/scoringSheetInfo';
import { DEFAULT_TIEBREAK_SLOTS, readTiebreakSlots, tiebreakSteps, manualStep } from '@/lib/manualTies';

// The class's own tiebreakers (First / Second + the judge's hand-set order), same as the score sheet uses.
const stepsFor = (settings, key) => {
  const row = (settings || []).find((x) => x.sheet_key === key);
  const saved = Array.isArray(row?.tiebreak) ? row.tiebreak.find((t) => t.type === 'maneuvers') : null;
  const order = Array.isArray(saved?.order) ? saved.order : [];
  const slots = readTiebreakSlots(row?.tiebreak, DEFAULT_TIEBREAK_SLOTS);
  return [...tiebreakSteps(slots, order), manualStep(row?.manual_order)];
};

/**
 * data = { rules, ents, sets, steps, custom } (as loadClassData returns, res is ignored).
 * Returns { sheets, latestBack } : one sheet per judge, and the back number touched most recently.
 */
export const buildLiveSheets = (data, book, judges) => {
  const rules = data.rules || DEFAULT_RULES;
  const res = judges.map((j) => {
    const ents = data.ents.filter((e) => e.sheet_key === j.key);
    const count = sheetForJudge({ ...data, res: [] }, book, j).maneuvers.length;
    const ranked = buildPlacings(ents, rules.starting_score, count, stepsFor(data.settings, j.key)).ranked;
    return {
      sheet_key: j.key,
      results: ranked.map((x) => ({ placing: x.placing, back_number: x.backNumber, work_order: x.workOrder, total: x.total, status: x.status })),
      _horses: ents.length,
    };
  });
  const sheets = judges.map((j, i) => {
    const saved = data.res.find((r) => r.sheet_key === j.key);
    // Nobody is scoring live for this judge: show the saved results if the class was completed (or typed from paper).
    if (res[i]._horses === 0 && saved) return { ...sheetForJudge(data, book, j), live: true };
    const s = sheetForJudge({ ...data, res: res[i]._horses > 0 ? [res[i]] : [] }, book, j);
    // "done" is what the tables use to decide between the table and "not completed": live = has horses.
    return { ...s, done: res[i]._horses > 0 ? s.done || true : undefined, live: true };
  });
  const latest = [...data.ents]
    .filter((e) => (e.maneuver_scores || []).some((v) => v !== null && v !== undefined && v !== '') || (e.penalties || []).length > 0)
    .sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || '')))[0];
  return { sheets, latestBack: latest ? String(latest.back_number) : '' };
};
