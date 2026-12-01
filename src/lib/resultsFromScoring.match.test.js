import { describe, it, expect } from 'vitest';
import { findItemIdForRow, judgesByClass } from './resultsFromScoring';

// A show like the test one: division ids are "AQHA-Open - Open All Aged", the portal says "Open All Aged".
const show = {
  disciplines: [
    { id: 1, name: 'Working Hunter', divisionOrder: ['AQHA-Open - Open All Aged', 'AQHA-Open - Open Junior'] },
  ],
  showBill: {
    days: [{
      id: 'd1', label: 'Sat',
      arenas: [{
        id: 'a1', name: 'Main',
        items: [
          { id: 'item-1', type: 'classBox', number: 1, classes: ['AQHA-Open - Open All Aged'] },
          { id: 'item-2', type: 'classBox', number: 2, classes: ['AQHA-Open - Open Junior'] },
          { id: 'item-3', type: 'classBox', number: 3, classes: ['AQHA-Open - Open Junior'], isSecondGo: true },
        ],
      }],
    }],
  },
};

describe('matching a Scoring Portal row to a scheduled class', () => {
  it('matches the short division name', () => {
    const row = { disciplineName: 'Working Hunter', divisionName: 'Open All Aged', associationId: 'AQHA', goNumber: null };
    expect(findItemIdForRow(show, row)).toBe('item-1');
  });
  it('picks Go 1 or Go 2 when a class is scheduled twice', () => {
    const base = { disciplineName: 'Working Hunter', divisionName: 'Open Junior', associationId: 'AQHA' };
    expect(findItemIdForRow(show, { ...base, goNumber: 1 })).toBe('item-2');
    expect(findItemIdForRow(show, { ...base, goNumber: 2 })).toBe('item-3');
  });
  it('returns null for a class that is not scheduled', () => {
    expect(findItemIdForRow(show, { disciplineName: 'Western Pleasure', divisionName: 'Open All Aged', associationId: 'AQHA' })).toBeNull();
  });
  it('groups completed judges by class, in A, B order', () => {
    const rows = [
      { key: 'k1', disciplineName: 'Working Hunter', divisionName: 'Open All Aged', associationId: 'AQHA', goNumber: null, judgeName: 'Brian' },
      { key: 'k2', disciplineName: 'Working Hunter', divisionName: 'Open All Aged', associationId: 'AQHA', goNumber: null, judgeName: 'Sarah' },
    ];
    const done = { k1: { results: [{ placing: 1, back_number: '1' }] }, k2: { results: [] } };
    const out = judgesByClass(show, rows, done);
    expect(out['item-1'].map((j) => j.title)).toEqual(['Judge A – Brian', 'Judge B – Sarah']);
  });

  it('matches when the schedule lists disciplineId::divisionId', () => {
    const alt = JSON.parse(JSON.stringify(show));
    alt.showBill.days[0].arenas[0].items = [{ id: 'x1', type: 'classBox', number: 1, classes: ['1::AQHA-Open - Open All Aged'] }];
    const row = { disciplineName: 'Working Hunter', divisionName: 'Open All Aged', associationId: 'AQHA', goNumber: null };
    expect(findItemIdForRow(alt, row)).toBe('x1');
  });
  it('falls back to the class name on the schedule', () => {
    const alt = JSON.parse(JSON.stringify(show));
    alt.showBill.days[0].arenas[0].items = [{ id: 'x2', type: 'classBox', number: 1, title: 'Working Hunter Open - Open All Aged', classes: ['something-else'] }];
    const row = { disciplineName: 'Working Hunter', divisionName: 'Open All Aged', associationId: 'AQHA', goNumber: null };
    expect(findItemIdForRow(alt, row)).toBe('x2');
  });
});
