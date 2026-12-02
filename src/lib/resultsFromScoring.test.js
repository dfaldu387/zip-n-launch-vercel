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

import { orderBySchedule } from './resultsFromScoring';

describe('Scoring Portal order and class numbers follow the Schedule', () => {
  // Schedule: #1 Trail Open, then #2 Reining Open (box titles carry discipline + division).
  const pd = {
    disciplines: [],
    showBill: { days: [{ id: 'd1', label: 'Sat', arenas: [{ id: 'a1', name: 'Main', items: [
      { id: 'i1', type: 'classBox', number: 1, title: 'Trail Open', classes: [] },
      { id: 'i2', type: 'classBox', number: 2, title: 'Reining Open', classes: [] },
    ] }] }] },
  };
  const row = (disciplineName, judgeName) => ({ key: `${disciplineName}-${judgeName}`, disciplineName, divisionName: 'Open', associationId: 'AQHA', goNumber: null, judgeName });

  it('sorts by Schedule order and adds the class number', () => {
    const out = orderBySchedule(pd, [row('Reining', 'A'), row('Trail', 'A')]);
    expect(out.map((r) => r.disciplineName)).toEqual(['Trail', 'Reining']);
    expect(out.map((r) => r.classNumber)).toEqual([1, 2]);
  });

  it('keeps judges of one class together in their old order', () => {
    const out = orderBySchedule(pd, [row('Reining', 'A'), row('Trail', 'A'), row('Reining', 'B'), row('Trail', 'B')]);
    expect(out.map((r) => `${r.disciplineName}-${r.judgeName}`)).toEqual(['Trail-A', 'Trail-B', 'Reining-A', 'Reining-B']);
  });

  it('puts unscheduled classes last with no number', () => {
    const out = orderBySchedule(pd, [row('Barrels', 'A'), row('Trail', 'A')]);
    expect(out.map((r) => r.disciplineName)).toEqual(['Trail', 'Barrels']);
    expect(out[1].classNumber).toBeNull();
  });

  it('with no Schedule keeps the old order and gives no numbers', () => {
    const out = orderBySchedule({ disciplines: [] }, [row('Reining', 'A'), row('Trail', 'A')]);
    expect(out.map((r) => r.disciplineName)).toEqual(['Reining', 'Trail']);
    expect(out.every((r) => r.classNumber === null)).toBe(true);
  });
});
