import { describe, it, expect } from 'vitest';
import { applyJudgeSet, removeJudgeSet, saveJudgeSet } from './scoringJudgeSets';

const set = { id: '1', name: 'Set 1', judges: ['Brian', 'Jody'], tiebreaker: 'Brian' };

describe('judge sets', () => {
    it('adds, changes and removes a set', () => {
        const one = saveJudgeSet({}, set);
        const two = saveJudgeSet(one, { ...set, judges: ['Sam'] });
        expect(two.scoringJudgeSets).toEqual([{ ...set, judges: ['Sam'], tiebreaker: '' }]);
        expect(removeJudgeSet(two, '1').scoringJudgeSets).toEqual([]);
    });

    it('puts the judges and tiebreaker on the ticked classes only', () => {
        const data = { scoringJudges: { c: ['Sam'] }, scoringTiebreakers: { b: 'Old' } };
        const next = applyJudgeSet(data, set, ['a', 'b']);
        expect(next.scoringJudges).toEqual({ a: ['Brian', 'Jody'], b: ['Brian', 'Jody'], c: ['Sam'] });
        expect(next.scoringTiebreakers).toEqual({ a: 'Brian', b: 'Brian' });
    });
});
