import { describe, it, expect } from 'vitest';
import { addNewScheduleClasses, findScheduleMismatches, hasMismatch, mergeDateMoves } from './scheduleBookDiff';

const A = 'AQHA-Amateur - Amateur';
const Y = 'AQHA-Youth - Youth';
const groups = [{ id: 'g1', name: 'My group', divisions: [{ id: A, baseId: A }] }];
const book = { id: 'trail', name: 'Trail', pattern: true, divisions: { AQHA: { 'Amateur - Amateur': true } }, divisionOrder: [A], patternGroups: groups };
const show = { id: 'trail', name: 'Trail', divisions: { AQHA: { 'Amateur - Amateur': true, 'Youth - Youth': true } }, divisionOrder: [A, Y], divisionDates: { [Y]: '2026-12-06' } };

describe('addNewScheduleClasses', () => {
  it('adds a new class ungrouped and leaves the groups alone', () => {
    const r = addNewScheduleClasses([show], [book]);
    expect(r.added).toEqual([{ discipline: 'Trail', className: 'Youth' }]);
    expect(r.disciplines[0].divisionOrder).toEqual([A, Y]);
    expect(r.disciplines[0].divisions.AQHA['Youth - Youth']).toBe(true);
    expect(r.disciplines[0].divisionDates[Y]).toBe('2026-12-06');
    expect(r.disciplines[0].patternGroups).toBe(groups);
  });
  it('does not bring back a class removed from the book later', () => {
    const first = addNewScheduleClasses([show], [book]);
    const again = addNewScheduleClasses([show], [book], first.known);
    expect(again.disciplines).toBeNull();
    expect(findScheduleMismatches({ disciplines: [show] }, { disciplines: [book] }).missing).toHaveLength(1);
  });
});

describe('findScheduleMismatches', () => {
  it('is quiet when they match', () => {
    expect(hasMismatch(findScheduleMismatches({ disciplines: [book] }, { disciplines: [book] }))).toBe(false);
  });
  it('reports ungrouped, removed and show date differences', () => {
    const added = addNewScheduleClasses([show], [book]).disciplines;
    const m = findScheduleMismatches({ disciplines: [show], startDate: '2026-12-04' }, { disciplines: added, startDate: '2026-12-05' });
    expect(m.ungrouped).toEqual([{ discipline: 'Trail', className: 'Youth' }]);
    expect(m.showDates).not.toBeNull();
    const gone = findScheduleMismatches({ disciplines: [{ ...show, divisions: { AQHA: { 'Youth - Youth': true } }, divisionOrder: [Y] }] }, { disciplines: [book] });
    expect(gone.removed).toEqual([{ discipline: 'Trail', className: 'Amateur' }]);
  });
});

describe('same discipline under different ids', () => {
  it('is matched by name, not listed on both sides', () => {
    const m = findScheduleMismatches({ disciplines: [{ ...book, id: 'other-id' }] }, { disciplines: [book] });
    expect(hasMismatch(m)).toBe(false);
  });
  it('still receives new classes', () => {
    expect(addNewScheduleClasses([{ ...show, id: 'other-id' }], [book]).added).toHaveLength(1);
  });
});

describe('mergeDateMoves', () => {
  const move = (from, to) => ({ discipline: 'Trail', className: 'Amateur', go: 1, from, to });
  it('keeps one line with the net change', () => {
    expect(mergeDateMoves([move('a', 'b')], [move('b', 'c')])).toEqual([move('a', 'c')]);
  });
  it('drops a class that came back to its first date', () => {
    expect(mergeDateMoves([move('a', 'b')], [move('b', 'a')])).toEqual([]);
  });
});
