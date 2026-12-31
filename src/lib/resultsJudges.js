// Results Entry: the judge lines of each scheduled class. Pure helpers, tested in resultsJudges.test.js.
import { judgeTitle } from '@/lib/classSheetRows';
import { isManualResult } from '@/lib/manualResults';
import { classIdOf, withSubLabel } from '@/lib/scoringSubTypes';

export const classKeyOf = classIdOf;

/**
 * { [scheduleItemId]: [{ key, row, title, group }] }. One schedule box can hold more than one
 * scoring class (for example two associations riding together); `group` then names it.
 */
export const judgeLinesByClass = (rows) => {
  const seen = new Map(); // class key -> judges so far, for the A, B, C letters
  const out = {};
  (rows || []).forEach((row) => {
    const ck = classKeyOf(row);
    const index = seen.get(ck) || 0;
    seen.set(ck, index + 1);
    // A silenced judge is not counted; the others keep their letters.
    if (!row.scheduleItemId || row.isSilenced) return;
    (out[row.scheduleItemId] ||= []).push({ key: row.key, row, title: `${judgeTitle(index, row.judgeName)}${row.isTiebreaker ? ' (Tiebreaker)' : ''}`, group: '' });
  });
  Object.values(out).forEach((lines) => {
    if (new Set(lines.map((l) => classKeyOf(l.row))).size < 2) return;
    lines.forEach((l) => {
      l.group = withSubLabel(`${l.row.associationId || ''} ${l.row.divisionName || ''}${l.row.goNumber ? ` (Go ${l.row.goNumber})` : ''}`.trim(), l.row);
    });
  });
  return out;
};

/** Where one judge line stands: 'tablet' | 'typed' | 'scoring' (live, not completed) | 'waiting'. */
export const lineSource = (saved, hasLiveEntries) => {
  if (saved && !isManualResult(saved)) return 'tablet';
  if (hasLiveEntries) return 'scoring';
  return saved ? 'typed' : 'waiting';
};

/** A class marked Final in Results Entry is frozen everywhere. */
export const isRowFinal = (projectData, row) => !!row?.scheduleItemId
  && projectData?.results?.classResults?.[row.scheduleItemId]?.status === 'final';

/** Judges to warn about before Mark Final: still scoring on the tablet, or nothing sent at all. */
export const unfinishedJudges = (lines, { saved, liveKeys, files, photos }) => (lines || []).flatMap((l) => {
  const source = lineSource(saved[l.key], liveKeys.has(l.key));
  const name = `${l.title}${l.group ? ` · ${l.group}` : ''}`;
  if (source === 'scoring') return [`${name}: still scoring`];
  const hasSheet = !!photos[l.key] || files.some((f) => f.judgeKey === l.key);
  return source === 'waiting' && !hasSheet ? [`${name}: nothing received`] : [];
});
