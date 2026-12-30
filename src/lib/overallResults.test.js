import { describe, it, expect } from 'vitest';
import { buildOverallResults, methodProblem, parsePoints } from './overallResults';

// results in the same shape a judge's sheet is saved in
const sheet = (scores) => {
  const sorted = Object.entries(scores).sort((a, b) => b[1] - a[1]);
  return sorted.map(([back, total], i) => ({ back_number: back, total, status: 'ok', placing: i + 1 }));
};
const judges = [
  { key: 'a', results: sheet({ 101: 74, 102: 80, 103: 71 }) },
  { key: 'b', results: sheet({ 101: 73, 102: 72, 103: 74 }) },
  { key: 'c', results: sheet({ 101: 75, 102: 71, 103: 70 }) },
];
const places = (rows) => rows.map((r) => [r.backNumber, r.total, r.placing]);

describe('buildOverallResults', () => {
  it('adds all scores', () => {
    expect(places(buildOverallResults(judges, { method: 'sum' }))).toEqual([['102', 223, 1], ['101', 222, 2], ['103', 215, 3]]);
  });

  it('averages the scores', () => {
    expect(places(buildOverallResults(judges, { method: 'average' }))).toEqual([['102', 74.3333, 1], ['101', 74, 2], ['103', 71.6667, 3]]);
  });

  it('drops one high and one low score and marks them', () => {
    const rows = buildOverallResults(judges, { method: 'drop' });
    expect(places(rows)).toEqual([['101', 74, 1], ['102', 72, 2], ['103', 71, 3]]);
    expect(rows[0].cells.map((c) => c.dropped)).toEqual([false, true, true]);
  });

  it('gives points for each judge placing', () => {
    expect(places(buildOverallResults(judges, { method: 'points' }))).toEqual([['101', 28, 1], ['102', 27, 2], ['103', 26, 3]]);
  });

  it('shares a place on equal totals', () => {
    const tied = [{ key: 'a', results: sheet({ 1: 70, 2: 72, 3: 60 }) }, { key: 'b', results: sheet({ 1: 72, 2: 70, 3: 60 }) }];
    expect(buildOverallResults(tied).map((r) => r.placing)).toEqual([1, 1, 3]);
  });

  it('never counts a missing score as zero', () => {
    const rows = buildOverallResults([judges[0], judges[1], { key: 'c', results: null }]);
    expect(rows.every((r) => r.state === 'pending' && r.placing === null && r.total === null)).toBe(true);
    expect(rows[0].note).toBe('Pending: 2 of 3');
  });

  it('holds a disqualified horse for review', () => {
    const dq = { key: 'c', results: [{ back_number: '101', total: 0, status: 'dq', placing: null }, ...judges[2].results.filter((x) => x.back_number !== '101')] };
    const rows = buildOverallResults([judges[0], judges[1], dq]);
    expect(rows.map((r) => [r.backNumber, r.state, r.placing])).toEqual([['102', 'ranked', 1], ['103', 'ranked', 2], ['101', 'review', null]]);
  });

  it('counts a zero score as 0', () => {
    const zero = { key: 'b', results: [{ back_number: '1', total: 0, status: 'zero', placing: 1 }] };
    expect(buildOverallResults([{ key: 'a', results: sheet({ 1: 70 }) }, zero])[0].total).toBe(70);
  });

  it('does not change the judges results', () => {
    const before = JSON.stringify(judges);
    buildOverallResults(judges, { method: 'drop' });
    expect(JSON.stringify(judges)).toBe(before);
  });
});

describe('methodProblem', () => {
  it('allows only points for timed or placing-only classes', () => {
    const timed = [{ results: [{ back_number: '1', total: 17.2, status: 'timed', placing: 1 }] }];
    const order = [{ results: [{ back_number: '1', total: null, status: 'ok', placing: 1 }] }];
    expect(methodProblem(timed, 'sum')).toContain('timed');
    expect(methodProblem(order, 'average')).toContain('placings only');
    expect(methodProblem(timed, 'points')).toBe('');
  });

  it('needs 3 judges to drop high and low', () => {
    expect(methodProblem(judges.slice(0, 2), 'drop')).toContain('3 judges');
  });
});

describe('parsePoints', () => {
  it('reads a comma list', () => {
    expect(parsePoints('10, 9, 8')).toEqual([10, 9, 8]);
    expect(parsePoints('10, x')).toBeNull();
  });
});
