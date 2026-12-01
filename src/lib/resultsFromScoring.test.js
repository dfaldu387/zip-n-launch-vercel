import { describe, it, expect } from 'vitest';
import { entriesFromJudge, scoringTypeOf, hasTypedResults, applyJudge } from './resultsFromScoring';

describe('Entry Results from Scoring Portal', () => {
  const placed = [
    { placing: 1, back_number: '202', total: 85, status: 'ok' },
    { placing: 2, back_number: '305', total: 84.5, status: 'ok' },
  ];
  it('turns saved placings into entries with the back number and score', () => {
    const e = entriesFromJudge(placed);
    expect(e.map((x) => x.backNumber)).toEqual(['202', '305']);
    expect(e[0]).toMatchObject({ placing: 1, score: 85, time: null, riderName: '' });
  });
  it('picks the scoring type', () => {
    expect(scoringTypeOf(placed)).toBe('scored');
    expect(scoringTypeOf([{ placing: 1, back_number: '1', total: null }])).toBe('placed');
    expect(scoringTypeOf([{ placing: 1, back_number: '1', total: 12.3, status: 'timed' }])).toBe('timed');
  });
  it('timed total goes to time, not score', () => {
    const e = entriesFromJudge([{ placing: 1, back_number: '1', total: 12.3, status: 'timed' }]);
    expect(e[0]).toMatchObject({ time: 12.3, score: null });
  });
  it('pulled rows are not typed results, but names and typed back numbers are protected', () => {
    const pulled = applyJudge({ entries: [], status: 'pending' }, { key: 'k', title: 'Judge A', results: placed });
    expect(pulled.status).toBe('in-progress');
    expect(hasTypedResults(pulled)).toBe(false);
    expect(hasTypedResults({ entries: [{ riderName: 'Sam' }] })).toBe(true);
    expect(hasTypedResults({ entries: [{ backNumber: '9' }] })).toBe(true);
  });
  it('keeps a final class final', () => {
    expect(applyJudge({ status: 'final', entries: [] }, { key: 'k', title: 't', results: placed }).status).toBe('final');
  });
});
