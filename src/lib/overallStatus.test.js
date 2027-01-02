import { describe, expect, it } from 'vitest';
import { overallClasses, overallProgress, tiebreakerFirst } from './overallStatus';

const row = (classKey, judgeName, extra = {}) => ({ classKey, judgeName, disciplineName: 'Horsemanship', divisionName: classKey, ...extra });
const rows = [
  row('a', 'Ann'), row('a', 'Bob', { isTiebreaker: true }),
  row('b', 'Ann'), row('b', 'Bob'),
  row('c', 'Ann'), row('c', 'Bob', { isSilenced: true }),
];

describe('overall class status', () => {
  it('needs settings and a tiebreaker judge, and skips one-judge classes', () => {
    expect(overallClasses({}, rows).map((c) => c.state)).toEqual(['none', 'none', 'single']);
    const saved = overallClasses({ overallResults: { a: {}, b: {} } }, rows);
    expect(saved.map((c) => c.state)).toEqual(['ready', 'noTie', 'single']);
    expect(overallProgress(saved)).toEqual({ total: 2, ready: 1 });
  });

  it('accepts a tie judge picked in the settings', () => {
    expect(overallClasses({ overallResults: { b: { tieJudge: 0 } } }, rows)[1].state).toBe('ready');
  });

  it('puts the tiebreaker line first without moving classes', () => {
    expect(tiebreakerFirst(rows).map((r) => `${r.classKey}-${r.judgeName}`))
      .toEqual(['a-Bob', 'a-Ann', 'b-Ann', 'b-Bob', 'c-Ann', 'c-Bob']);
  });
});
