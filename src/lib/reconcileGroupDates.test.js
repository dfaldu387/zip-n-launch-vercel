import { describe, it, expect } from 'vitest';
import { reconcileGroupDates } from './reconcileGroupDates';

const go = (d) => ({ hasGo2: false, go1Date: d, go2Date: null });
const disc = (dates, groups) => ({
  id: 'wr',
  divisionDates: dates,
  divisionGos: Object.fromEntries(Object.entries(dates).map(([k, v]) => [k, go(v)])),
  patternGroups: groups,
});
const g = (name, ids) => ({ id: name, name, divisions: ids.map((id) => ({ id })) });

describe('reconcileGroupDates', () => {
  it('moves classes on another day out of the group and keeps the main day name', () => {
    const d = disc(
      { a: '2026-12-06', b: '2026-12-07', c: '2026-12-05', d: '2026-12-05', e: '2026-12-05' },
      [g('Group 1 — Dec 5', ['a', 'b', 'c', 'd', 'e'])],
    );
    const { discipline, moved } = reconcileGroupDates(d);
    expect(moved).toBe(2);
    expect(discipline.patternGroups[0].divisions.map((x) => x.id)).toEqual(['c', 'd', 'e']);
    expect(discipline.patternGroups[0].name).toBe('Group 1 — Dec 5');
  });

  it('renames an auto name when the whole group moved to a new day', () => {
    const d = disc({ a: '2026-12-06', b: '2026-12-06' }, [g('Group 2 — Dec 5', ['a', 'b'])]);
    const { discipline, moved } = reconcileGroupDates(d);
    expect(moved).toBe(0);
    expect(discipline.patternGroups[0].name).toBe('Group 2 — Dec 6');
  });

  it('never renames a name a person typed', () => {
    const d = disc({ a: '2026-12-06' }, [g('My trail group', ['a'])]);
    expect(reconcileGroupDates(d).discipline).toBe(d);
  });

  it('returns the same object when nothing changes', () => {
    const d = disc({ a: '2026-12-05', b: '2026-12-05' }, [g('Group 1 — Dec 5', ['a', 'b'])]);
    expect(reconcileGroupDates(d).discipline).toBe(d);
  });

  it('keeps classes without a date and tie goes to the earlier day', () => {
    const d = disc({ a: '2026-12-06', b: '2026-12-05' }, [g('Group 1', ['a', 'b', 'x'])]);
    const { discipline } = reconcileGroupDates(d);
    expect(discipline.patternGroups[0].divisions.map((x) => x.id)).toEqual(['b', 'x']);
  });
});
