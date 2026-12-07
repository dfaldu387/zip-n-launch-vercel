import { describe, it, expect } from 'vitest';
import { buildClassSheetRows, judgeTitle, summarizeClass } from './classSheetRows';

describe('class sheet rows', () => {
  it('titles judges A, B...', () => {
    expect(judgeTitle(0, 'Brian')).toBe('Judge A – Brian');
    expect(judgeTitle(1, '')).toBe('Judge B');
  });
  it('keeps the saved placing order and attaches scores by back number', () => {
    const results = [{ placing: 1, back_number: '202', total: 71 }, { placing: 2, back_number: '305', total: 70 }];
    const entries = [
      { back_number: '305', maneuver_scores: [0, 0], penalties: [] },
      { back_number: '202', maneuver_scores: [1, 0], penalties: [] },
    ];
    const rows = buildClassSheetRows(results, entries, 70, 2);
    expect(rows.map((r) => r.backNumber)).toEqual(['202', '305']);
    expect(rows[0].scores).toEqual([1, 0]);
  });
  it('a horse with no entry still prints', () => {
    const rows = buildClassSheetRows([{ placing: 1, back_number: '9', total: 5 }], [], 70, 2);
    expect(rows[0].scores).toBeNull();
  });
});

describe('class summary', () => {
  it('counts entries and averages only scored horses', () => {
    const s = summarizeClass([
      { status: 'ok', total: 70, penaltyTotal: 0 },
      { status: 'ok', total: 66, penaltyTotal: 3 },
      { status: 'dq', total: null },
      { status: 'no_time', total: null },
    ]);
    expect(s).toMatchObject({ entries: 4, scored: 2, dq: 1, noTime: 1, high: 70, low: 66, average: 68, avgPenalty: 1.5 });
  });
  it('returns empty numbers for a class with no scores', () => {
    expect(summarizeClass([])).toMatchObject({ entries: 0, scored: 0, high: null, low: null, average: null });
  });
});
