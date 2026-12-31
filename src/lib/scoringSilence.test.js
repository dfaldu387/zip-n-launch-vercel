import { describe, it, expect } from 'vitest';
import { setSilenced, countedOnly, withSeats } from './scoringSilence';
import { markTiebreakers } from './scoringClasses';
import { judgesByClass } from './scoringJudgeNeed';
import { judgeLinesByClass } from './resultsJudges';

const rows = ['Ann', 'Bob', 'Cy'].map((judgeName) => ({ key: `c-${judgeName}`, classKey: 'c-', judgeName, scheduleItemId: 'i1' }));
const data = setSilenced({ scoringJudges: { 'c-': ['Ann', 'Bob', 'Cy'] }, scoringTiebreakers: { 'c-': 'Bob' } }, 'c-', 'Bob', true);

describe('silenced judge', () => {
  it('can be turned on again', () => {
    expect(data.scoringSilenced).toEqual({ 'c-': ['Bob'] });
    expect(setSilenced(data, 'c-', 'Bob', false).scoringSilenced).toEqual({});
  });

  it('is marked, is no tiebreaker and is not counted as a judge of the class', () => {
    const marked = markTiebreakers(rows, data);
    expect(marked.map((r) => !!r.isSilenced)).toEqual([false, true, false]);
    expect(marked[1].isTiebreaker).toBeFalsy();
    expect(judgesByClass(marked)).toEqual({ 'c-': 2 });
  });

  it('leaves the results lines, and the others keep their letters', () => {
    const lines = judgeLinesByClass(markTiebreakers(rows, data)).i1;
    expect(lines.map((l) => l.title)).toEqual(['Judge A \u2013 Ann', 'Judge C \u2013 Cy']);
  });

  it('drops the sheet along with the judge', () => {
    const out = countedOnly(withSeats(markTiebreakers(rows, data)), ['a', 'b', 'c']);
    expect(out.sheets).toEqual(['a', 'c']);
    expect(out.judges.map((j) => j.seat)).toEqual([0, 2]);
  });
});
