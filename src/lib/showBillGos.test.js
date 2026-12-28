import { describe, it, expect } from 'vitest';
import { getAllClassItems, getUnplacedClasses, syncGoClasses, renumberShowBill } from './showBillUtils';
import { getScheduledClasses } from './resultsUtils';
import { findItemIdForRow } from './resultsFromScoring';
import { classesOffDay } from './layoutDayCheck';

const TWO = 'AHA-Open';
const ONE = 'AHA-Novice';
const box = (id, classes, extra = {}) => ({ id, type: 'classBox', number: 0, title: '', classes, ...extra });

const show = (items = [], gos = { [TWO]: { hasGo2: true, go1Date: '2027-02-18', go2Date: '2027-02-20' } }) => ({
  disciplines: [{ id: 'd', name: 'Trail', divisionOrder: [TWO, ONE], divisionGos: gos }],
  showBill: {
    settings: { numberingMode: 'global' },
    closedArenas: {},
    days: [{ id: 'day1', date: '2027-02-18', arenas: [{ id: 'a', name: 'Arena 1', items }] }],
  },
});

const items = (s) => s.showBill.days[0].arenas[0].items;
const unplaced = (s) => getUnplacedClasses(s).map((c) => c.name);
const sync = (s) => syncGoClasses(s.showBill, getAllClassItems(s));

describe('two-go classes in the schedule', () => {
  it('lists Go 1 and Go 2 for a two-go class and no label for a single go', () => {
    expect(getAllClassItems(show()).map((c) => [c.id, c.name])).toEqual([
      ['d::AHA-Open', 'Trail Open (Go 1)'],
      ['d::AHA-Open::go2', 'Trail Open (Go 2)'],
      ['d::AHA-Novice', 'Trail Novice'],
    ]);
  });

  it('keeps an already placed box as Go 1 and leaves Go 2 to place', () => {
    for (const id of ['d::AHA-Open', 'AHA-Open']) {
      expect(unplaced(show([box('x', [id])]))).toEqual(['Trail Open (Go 2)', 'Trail Novice']);
    }
  });

  it('counts a box made with "Add Second Go" as Go 2, not as a second Go 1', () => {
    const second = box('y', ['d::AHA-Open'], { isSecondGo: true });
    expect(unplaced(show([box('x', ['d::AHA-Open']), second]))).toEqual(['Trail Novice']);
    expect(unplaced(show([second]))).toEqual(['Trail Open (Go 1)', 'Trail Novice']);
  });

  it('labels an already placed box, but never a name the user typed', () => {
    const s = show([box('x', ['d::AHA-Open'], { title: 'Trail Open' }), box('y', ['d::AHA-Open::go2'], { title: 'Championship Trail' })]);
    expect(sync(s).days[0].arenas[0].items.map((i) => i.title)).toEqual(['Trail Open (Go 1)', 'Championship Trail']);
  });

  it('returns the same object when nothing changes', () => {
    const s = show([box('x', ['d::AHA-Open'], { title: 'Trail Open (Go 1)' })]);
    expect(sync(s)).toBe(s.showBill);
  });

  it('removes the Go 2 box and the label when the second go is switched off', () => {
    const s = show(
      [box('x', ['d::AHA-Open'], { title: 'Trail Open (Go 1)' }), box('y', ['d::AHA-Open::go2'], { title: 'Trail Open (Go 2)' }), box('z', ['d::AHA-Novice'], { title: 'Trail Novice' })],
      { [TWO]: { hasGo2: false, go1Date: '2027-02-18' } },
    );
    const out = sync(s).days[0].arenas[0].items;
    expect(out.map((i) => [i.id, i.title, i.number])).toEqual([['x', 'Trail Open', 1], ['z', 'Trail Novice', 2]]);
  });

  it('does not remove anything when the class itself is not loaded', () => {
    const s = show([box('y', ['other::AHA-Open::go2'], { title: 'Kept' })]);
    expect(sync(s)).toBe(s.showBill);
  });

  it('numbers Go 2 with its own number and matches each scoring row to its go', () => {
    const s = show([box('x', ['d::AHA-Open']), box('y', ['d::AHA-Open::go2'])]);
    s.showBill = renumberShowBill(s.showBill);
    expect(items(s).map((i) => i.number)).toEqual([1, 2]);
    expect(getScheduledClasses(s).map((c) => c.isSecondGo)).toEqual([false, true]);
    const row = { disciplineName: 'Trail', divisionName: 'Open', associationId: 'AHA' };
    expect(findItemIdForRow(s, { ...row, goNumber: 1 })).toBe('x');
    expect(findItemIdForRow(s, { ...row, goNumber: 2 })).toBe('y');
  });

  it('warns about the wrong day using the date of that go', () => {
    const [go1, go2] = getAllClassItems(show());
    expect(classesOffDay([go1], '2027-02-18')).toEqual([]);
    expect(classesOffDay([go2], '2027-02-20')).toEqual([]);
    expect(classesOffDay([go2], '2027-02-18')).toHaveLength(1);
  });
});
