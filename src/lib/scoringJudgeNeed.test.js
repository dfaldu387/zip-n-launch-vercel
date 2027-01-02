import { describe, it, expect } from 'vitest';
import { judgeNeed, needText, saveNumber, saveWho, assignCounts, assignmentProgress } from './scoringJudgeNeed';

const old = { scoringJudgeDefault: { count: 3, mode: 'same', judges: ['A', 'B', 'C'], tiebreaker: 'C' } };

describe('judge number and assignments', () => {
    it('reads a setup saved before the two boxes as "same number"', () => {
        expect(judgeNeed(old, 'x')).toBe(3);
        expect(judgeNeed({}, 'x')).toBe(0);
    });

    it('uses the class number only for "unique number"', () => {
        const data = assignCounts(old, ['x'], 2);
        expect(judgeNeed(data, 'x')).toBe(2);
        expect(judgeNeed(data, 'y')).toBe(0);
        expect(data.scoringJudgeDefault).toMatchObject({ countMode: 'unique', mode: 'unique', judges: [] });
        expect(judgeNeed(saveNumber(data, { count: 1, countMode: 'same' }), 'x')).toBe(1);
    });

    it('cuts the show judges and tiebreaker to a smaller number', () => {
        expect(saveNumber(old, { count: 2, countMode: 'same' }).scoringJudgeDefault)
            .toMatchObject({ count: 2, judges: ['A', 'B'], tiebreaker: '' });
    });

    it('saving who keeps the number', () => {
        expect(saveWho(old, { mode: 'unique', judges: [], tiebreaker: '' }).scoringJudgeDefault).toMatchObject({ count: 3, mode: 'unique' });
    });

    it('says what is missing', () => {
        expect(needText(0, 2)).toBe('Choose 2 judges');
        expect(needText(1, 2)).toBe('Choose 1 more judge');
        expect(needText(3, 2)).toBe('2 judges needed, 3 listed');
        expect(needText(3, 3)).toBe('');
        expect(needText(3, 0)).toBe('');
    });
});

describe('assignmentProgress', () => {
    const rows = [
        { classKey: 'a', judgeName: 'Ann' }, { classKey: 'a', judgeName: 'Bob' },
        { classKey: 'b', judgeName: 'Ann' },
        { classKey: 'c', judgeName: '' },
    ];
    it('counts classes that have judges, in the number asked for', () => {
        expect(assignmentProgress({}, rows)).toEqual({ total: 3, ready: 2 });
        expect(assignmentProgress({ scoringJudgeDefault: { count: 2 } }, rows)).toEqual({ total: 3, ready: 1 });
    });
});
