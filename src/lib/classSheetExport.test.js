import { describe, it, expect } from 'vitest';
import { buildJudgeSheetRows } from '@/lib/classSheetExport';

const sheet = {
  maneuvers: ['Spin', 'Stop'], ownNumbers: false, showTotals: true, done: true,
  lines: [
    { placing: null, status: 'dq', backNumber: '5', workOrder: 1, total: null, scores: null, notes: '' },
    { placing: 1, status: 'ok', backNumber: '12', riderName: 'Ann', horseName: 'Zip', workOrder: 2, total: 72.5, scores: [1, 0.5], penaltyTotal: 2, notes: 'good', maneuverNotes: [{ maneuver: 'Spin', note: 'fast' }] },
  ],
};

describe('buildJudgeSheetRows', () => {
  it('writes header, sorts by placing, keeps numbers as numbers', () => {
    const rows = buildJudgeSheetRows(sheet, 'Judge A', 'Info');
    expect(rows[3]).toEqual(['Place', 'Back #', 'Rider', 'Horse', 'Work order', 'M1', 'M2', 'Penalty', 'Total', 'Notes']);
    expect(rows[4]).toEqual([1, '12', 'Ann', 'Zip', 2, 1, 0.5, 2, 72.5, 'good | Spin: fast']);
    expect(rows[5][0]).toBe('DQ');
    expect(rows[5][8]).toBe('DQ');
    expect(rows.slice(-3)).toEqual([['Maneuver descriptions'], ['M1', 'Spin'], ['M2', 'Stop']]);
  });
});
