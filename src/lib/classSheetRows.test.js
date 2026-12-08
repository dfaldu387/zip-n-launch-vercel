import { describe, it, expect } from 'vitest';
import { buildClassSheetRows, judgeTitle, summarizeClass, publicSheetOf, groupPublicClasses } from './classSheetRows';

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

describe('public copy of a class', () => {
  const sheet = { maneuvers: ['Walk'], showTotals: true, lines: [{ placing: 1, backNumber: '205', total: 71, notes: 'private', maneuverNotes: [{ maneuver: 'Walk', note: 'private' }] }] };

  it('never carries judge notes', () => {
    const p = publicSheetOf(sheet, { classKey: 'c1', judgeIndex: 0 });
    expect(JSON.stringify(p)).not.toContain('private');
    expect(p.lines[0]).toMatchObject({ placing: 1, backNumber: '205', total: 71 });
  });

  it('groups judges back into one class in judge order and class order', () => {
    const make = (classKey, judgeIndex, classNumber) => publicSheetOf(sheet, { classKey, judgeIndex, classNumber, judgeName: `j${judgeIndex}` });
    const classes = groupPublicClasses([make('b', 0, 9), make('a', 1, 8), make('a', 0, 8)]);
    expect(classes.map((c) => c.classKey)).toEqual(['a', 'b']);
    expect(classes[0].judges.map((j) => j.judgeName)).toEqual(['j0', 'j1']);
  });
});
