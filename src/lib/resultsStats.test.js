import { describe, it, expect } from 'vitest';
import { getResultsStats, hasEntryData, finalScoreSheetFiles } from './resultsUtils';

describe('getResultsStats with the schedule', () => {
    const scheduled = [{ itemId: 'a' }, { itemId: 'b' }, { itemId: 'c' }];

    it('counts every scheduled class even before results are saved', () => {
        expect(getResultsStats({}, scheduled)).toMatchObject({ total: 3, withData: 0, finalized: 0, percentComplete: 0 });
    });

    it('counts finalized and typed classes among the scheduled ones', () => {
        const results = {
            a: { status: 'final', entries: [{ riderName: 'Sam' }] },
            b: { status: 'pending', entries: [{ riderName: 'Jo' }] },
            gone: { status: 'final', entries: [{ riderName: 'Old' }] }, // no longer scheduled
        };
        expect(getResultsStats(results, scheduled)).toMatchObject({ total: 3, withData: 2, finalized: 1, percentComplete: 33 });
    });

    it('keeps the old behaviour without a schedule', () => {
        expect(getResultsStats({ a: { status: 'final', entries: [] } }).total).toBe(1);
    });
});

describe('hasEntryData', () => {
    it('keeps a row with only a back number or only a score', () => {
        expect(hasEntryData({ riderName: '', backNumber: '909' })).toBe(true);
        expect(hasEntryData({ score: 0 })).toBe(true);
    });
    it('drops a blank row', () => {
        expect(hasEntryData({ placing: 1, riderName: ' ', horseName: '', score: null, time: null, backNumber: '' })).toBe(false);
    });
});

describe('finalScoreSheetFiles', () => {
  it('lists the files of Final classes only', () => {
    const file = (id) => ({ id, path: `u/s/results-score-sheets/${id}.jpg`, judgeTitle: 'Judge A' });
    const out = finalScoreSheetFiles({
      a: { classNumber: 2, className: 'Reining', status: 'final', scoreSheets: [file('1')] },
      b: { classNumber: 1, className: 'Trail', status: 'in-progress', scoreSheets: [file('2')] },
      c: { classNumber: 3, className: 'Pleasure', status: 'final', scoreSheets: [] },
    });
    expect(out.map((c) => c.className)).toEqual(['Reining']);
    expect(finalScoreSheetFiles(undefined)).toEqual([]);
  });
});
