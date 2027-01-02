// Is each class ready for overall results? Used by the Scoring Portal button, its "Result config"
// column and the class list of "Configuring Overall Results". Tested in overallStatus.test.js.
import { resolveSettings } from '@/lib/overallResults';
import { classLabel, classList } from '@/lib/scoringJudgeSets';

/**
 * One entry per class, in the order of the rows. state:
 *   'single' - fewer than two counted judges, so there are no overall results
 *   'none'   - no calculation settings saved
 *   'noTie'  - settings saved, but no tiebreaker judge
 *   'ready'  - both are there
 */
export const overallClasses = (projectData, rows) => {
  const counted = new Map();
  const tiebreakers = new Map();
  (rows || []).forEach((r) => {
    if (!r.judgeName || r.isSilenced) return;
    if (!counted.has(r.classKey)) counted.set(r.classKey, []);
    counted.get(r.classKey).push(r.judgeName);
    if (r.isTiebreaker) tiebreakers.set(r.classKey, r.judgeName);
  });
  return classList(rows || []).map((c) => {
    const judgeNames = counted.get(c.classKey) || [];
    const itemId = c.scheduleItemId || null;
    const { settings, source } = resolveSettings(projectData, c.classKey, itemId);
    const tiebreaker = tiebreakers.get(c.classKey) || '';
    // A tie judge picked by position in the settings decides ties just as well.
    const hasTie = !!tiebreaker || typeof settings.tieJudge === 'number';
    const state = judgeNames.length < 2 ? 'single' : source === 'start' ? 'none' : hasTie ? 'ready' : 'noTie';
    return {
      classKey: c.classKey,
      itemId,
      label: classLabel(c),
      discipline: c.disciplineName,
      judgeNames,
      judges: judgeNames.length,
      tiebreaker,
      settings,
      source,
      state,
    };
  });
};

/** { total: classes with overall results, ready: how many are complete } */
export const overallProgress = (classes) => {
  const eligible = classes.filter((c) => c.state !== 'single');
  return { total: eligible.length, ready: eligible.filter((c) => c.state === 'ready').length };
};

/** The tiebreaker judge's line first inside each class. For display only: judge letters do not change. */
export const tiebreakerFirst = (rows) => {
  const byClass = new Map();
  rows.forEach((r) => {
    if (!byClass.has(r.classKey)) byClass.set(r.classKey, []);
    byClass.get(r.classKey).push(r);
  });
  return [...byClass.values()].flatMap((lines) => [...lines].sort((a, b) => !!b.isTiebreaker - !!a.isTiebreaker));
};
