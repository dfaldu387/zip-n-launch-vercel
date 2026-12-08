import { describe, it, expect } from 'vitest';
import { judgeLinesByClass, lineSource, isRowFinal, unfinishedJudges } from './resultsJudges';
import { withDayArena } from './scoringPosting';
import { buildManualResults, rowsFromResults } from './manualResults';

const row = (key, divisionName, judgeName, scheduleItemId = 'box1') => ({ key, divisionName, judgeName, scheduleItemId, associationId: 'AQHA', disciplineName: 'Reining' });

describe('results judge lines', () => {
  it('lists every judge of a class with A, B letters', () => {
    const lines = judgeLinesByClass([row('a', 'Amateur', 'Ann'), row('b', 'Amateur', 'Bo'), row('c', 'Open', 'Cy', null)]);
    expect(lines.box1.map((l) => l.title)).toEqual(['Judge A – Ann', 'Judge B – Bo']);
    expect(lines.box1[0].group).toBe('');
    expect(Object.keys(lines)).toEqual(['box1']);
  });

  it('names the class when one schedule box holds two', () => {
    const lines = judgeLinesByClass([row('a', 'Amateur', 'Ann'), row('c', 'Open', 'Ann')]);
    expect(lines.box1.map((l) => l.group)).toEqual(['AQHA Amateur', 'AQHA Open']);
  });

  it('lets tablet results win over typed ones', () => {
    expect(lineSource({ results: [{ back_number: '1' }] }, false)).toBe('tablet');
    expect(lineSource({ results: [{ manual: true }] }, true)).toBe('scoring');
    expect(lineSource({ results: [{ manual: true }] }, false)).toBe('typed');
    expect(lineSource(null, false)).toBe('waiting');
  });

  it('knows a Final class', () => {
    const pd = { results: { classResults: { box1: { status: 'final' } } } };
    expect(isRowFinal(pd, row('a', 'Amateur', 'Ann'))).toBe(true);
    expect(isRowFinal(pd, row('a', 'Amateur', 'Ann', null))).toBe(false);
  });

  it('names the judges who are not finished', () => {
    const lines = ['a', 'b', 'c', 'd'].map((key) => ({ key, title: key, group: '' }));
    const missing = unfinishedJudges(lines, {
      saved: { a: { results: [{ manual: true }] } }, liveKeys: new Set(['b']), files: [{ judgeKey: 'c' }], photos: {},
    });
    expect(missing).toEqual(['b: still scoring', 'd: nothing received']);
  });

  it('adds day and arena only to a public copy that has none', () => {
    const slot = { dayLabel: 'Saturday', arenaName: 'Main' };
    expect(withDayArena({ classKey: 'k' }, slot)).toEqual({ classKey: 'k', dayLabel: 'Saturday', arenaName: 'Main' });
    expect(withDayArena({ arenaName: '' }, slot)).toBeNull();
    expect(withDayArena({ classKey: 'k' }, undefined)).toBeNull();
  });

  it('keeps optional rider and horse names with a typed placing', () => {
    const { results } = buildManualResults([{ backNumber: '9', value: '70', dq: false, placing: '', riderName: ' Sam ', horseName: '' }], 'score');
    expect(results[0].rider_name).toBe('Sam');
    expect('horse_name' in results[0]).toBe(false);
    expect(rowsFromResults(results)[0].riderName).toBe('Sam');
  });
});
