import { describe, it, expect } from 'vitest';
import { buildOverallResults, settingsProblem, defaultOrder, resolveSettings, saveClassSettings } from './overallResults';

// results in the same shape a judge's sheet is saved in
const sheet = (scores) => {
  const sorted = Object.entries(scores).sort((a, b) => b[1] - a[1]);
  return sorted.map(([back, total], i) => ({ back_number: back, total, status: 'ok', placing: i + 1 }));
};
const placed = (...backs) => backs.map((back, i) => ({ back_number: back, total: null, status: 'ok', placing: i + 1 }));
const judges = [
  { key: 'a', name: 'Judge A', results: sheet({ 101: 74, 102: 80, 103: 71 }) },
  { key: 'b', name: 'Judge B', results: sheet({ 101: 73, 102: 72, 103: 74 }) },
  { key: 'c', name: 'Judge C', results: sheet({ 101: 75, 102: 71, 103: 70 }) },
];
const scores = { type: 'scoring', calc: 'scoreSum' };
const places = (rows) => rows.map((r) => [r.backNumber, r.total, r.placing]);

// The example in Robert's page: 5 judges, the columns J1..J5.
const robert = [
  placed('224', '218', '206', '231'),
  placed('218', '224', '206', '231'),
  placed('224', '206', '218', '231'),
  placed('206', '218', '224', '231'),
  placed('218', '224', '206', '231'),
].map((results, i) => ({ key: i, name: `Judge ${i + 1}`, results }));

describe('buildOverallResults', () => {
  it('matches the example: points added, tie goes to judge 1', () => {
    const rows = buildOverallResults(robert);
    expect(places(rows)).toEqual([['224', 46, 1], ['218', 46, 2], ['206', 43, 3], ['231', 35, 4]]);
    expect(rows[0].note).toBe('Tie decided by Judge 1');
  });

  it('follows another tie judge', () => {
    expect(buildOverallResults(robert, { tieJudge: 1 })[0].backNumber).toBe('218');
  });

  it('shares the place without a tie judge', () => {
    const rows = buildOverallResults(robert, { tieJudge: null });
    expect(rows.slice(0, 2).map((r) => [r.placing, r.note])).toEqual([[1, 'Tie: decide by hand'], [1, 'Tie: decide by hand']]);
  });

  it('uses the second tie judge when the first cannot decide', () => {
    const same = [{ results: [{ back_number: '1', placing: 1 }, { back_number: '2', placing: 1 }] }, { results: placed('2', '1') }];
    const rows = buildOverallResults(same, { calc: 'pointsSum', points: [10, 10], tieJudge: 0, tieJudge2: 1 });
    expect(rows.map((r) => [r.backNumber, r.placing])).toEqual([['2', 1], ['1', 2]]);
  });

  it('adds and averages scores', () => {
    expect(places(buildOverallResults(judges, scores))).toEqual([['102', 223, 1], ['101', 222, 2], ['103', 215, 3]]);
    expect(places(buildOverallResults(judges, { ...scores, calc: 'scoreAvg' }))[0]).toEqual(['102', 74.3333, 1]);
  });

  it('drops the best, the worst, or both for each horse', () => {
    const run = (judgeUse) => buildOverallResults(judges, { ...scores, judgeUse }).map((r) => [r.backNumber, r.total]);
    expect(run('dropHigh')).toEqual([['101', 147], ['102', 143], ['103', 141]]);
    expect(run('dropLow')).toEqual([['102', 152], ['101', 149], ['103', 145]]);
    expect(run('dropBoth')).toEqual([['101', 74], ['102', 72], ['103', 71]]);
  });

  it('drops the best placing, not the biggest number', () => {
    const rows = buildOverallResults(robert, { calc: 'placeSum', order: 'low', judgeUse: 'dropHigh' });
    const horse = rows.find((r) => r.backNumber === '224');
    expect(horse.total).toBe(8); // 1,2,1,3,2 without one 1st
    expect(horse.cells.map((c) => c.dropped)).toEqual([true, false, false, false, false]);
  });

  it('lets the lowest placing numbers win', () => {
    expect(defaultOrder('placeSum')).toBe('low');
    expect(places(buildOverallResults(robert, { calc: 'placeSum', order: 'low' })).map((r) => r[1])).toEqual([9, 9, 12, 20]);
  });

  it('uses only the chosen judges, and an unchosen tie judge can still decide', () => {
    const rows = buildOverallResults(robert, { judgeUse: 'custom', chosen: [3, 4], tieJudge: 0 });
    expect(places(rows).slice(0, 2)).toEqual([['218', 19, 1], ['206', 18, 2]]);
    expect(rows[0].cells.map((c) => c.dropped)).toEqual([true, true, true, false, false]);
  });

  it('gives the set points to a horse that is not placed', () => {
    const one = [{ results: [{ back_number: '1', total: 0, status: 'ok', placing: null }] }];
    expect(buildOverallResults(one, { unplaced: 0.5 })[0].total).toBe(0.5);
    expect(buildOverallResults(one, { calc: 'placeSum' })[0].note).toBe('Not placed by a judge');
  });

  it('never counts a missing result as zero', () => {
    const rows = buildOverallResults([judges[0], judges[1], { key: 'c', results: null }]);
    expect(rows.every((r) => r.state === 'pending' && r.placing === null && r.total === null)).toBe(true);
    expect(rows[0].note).toBe('Pending: 2 of 3');
  });

  it('holds a disqualified horse for review', () => {
    const dq = { key: 'c', results: [{ back_number: '101', total: 0, status: 'dq', placing: null }, ...judges[2].results.filter((x) => x.back_number !== '101')] };
    const rows = buildOverallResults([judges[0], judges[1], dq], scores);
    expect(rows.map((r) => [r.backNumber, r.state, r.placing])).toEqual([['102', 'ranked', 1], ['103', 'ranked', 2], ['101', 'review', null]]);
  });

  it('counts a zero score as 0', () => {
    const zero = { key: 'b', results: [{ back_number: '1', total: 0, status: 'zero', placing: 1 }] };
    expect(buildOverallResults([{ key: 'a', results: sheet({ 1: 70 }) }, zero], scores)[0].total).toBe(70);
  });

  it('does not change the judges results', () => {
    const before = JSON.stringify(judges);
    buildOverallResults(judges, { ...scores, judgeUse: 'dropBoth' });
    expect(JSON.stringify(judges)).toBe(before);
  });
});

describe('settingsProblem', () => {
  it('allows only placings for timed or placing-only classes', () => {
    const timed = [{ results: [{ back_number: '1', total: 17.2, status: 'timed', placing: 1 }] }];
    expect(settingsProblem(timed, scores)).toContain('timed');
    expect(settingsProblem(robert, scores)).toContain('placings only');
    expect(settingsProblem(timed)).toBe('');
  });

  it('needs enough judges to drop', () => {
    expect(settingsProblem(judges.slice(0, 2), { judgeUse: 'dropBoth' })).toContain('at least 3 judges');
    expect(settingsProblem(judges, { judgeUse: 'custom', chosen: [] })).toContain('at least one judge');
  });
});

describe('resolveSettings', () => {
  const pd = { overallResultsDefault: { calc: 'pointsAvg' }, overallResults: { box1: { calc: 'placeSum', judgeNames: ['x'] } } };
  it('uses the class settings, then the show settings, then the starting ones', () => {
    expect(resolveSettings(pd, 'box1')).toMatchObject({ source: 'class', settings: { calc: 'placeSum' } });
    expect(resolveSettings(pd, 'box1').settings.judgeNames).toBeUndefined();
    expect(resolveSettings(pd, 'box2')).toMatchObject({ source: 'show', settings: { calc: 'pointsAvg' } });
    expect(resolveSettings({}, 'box2')).toMatchObject({ source: 'start', settings: { calc: 'pointsSum' } });
  });

  it('lets the marked Tiebreaker judge decide ties', () => {
    const marked = robert.map((j, i) => ({ ...j, tiebreaker: i === 1 }));
    expect(buildOverallResults(marked)[0].backNumber).toBe('218');
  });
});

describe('settings per class key', () => {
  const pd = { overallResults: { box1: { calc: 'placeSum' } } };
  const classes = [{ classKey: 'a', itemId: 'box1' }, { classKey: 'b', itemId: null }];

  it('prefers the class key and falls back to the older schedule box entry', () => {
    const next = saveClassSettings(pd, classes, { calc: 'pointsAvg' });
    expect(resolveSettings(next, 'a', 'box1').settings.calc).toBe('pointsAvg');
    expect(resolveSettings(next, 'b', null).settings.calc).toBe('pointsAvg');
    expect(resolveSettings(next, 'c', 'box1').settings.calc).toBe('placeSum');
  });

  it('removes both entries when a class goes back to the show settings', () => {
    const next = saveClassSettings(saveClassSettings(pd, classes, { calc: 'pointsAvg' }), classes, null);
    expect(next.overallResults).toEqual({});
  });
});
