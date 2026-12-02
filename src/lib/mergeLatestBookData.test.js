import { describe, it, expect } from 'vitest';
import { mergeLatestBookData, copyClassDayMaps } from './mergeLatestBookData';

const disc = (date, extra = {}) => ({
  id: 'wr', name: 'Western Riding',
  divisionDates: date ? { amateur: date } : {},
  divisionGos: date ? { amateur: { hasGo2: false, go1Date: date, go2Date: null } } : {},
  ...extra,
});

describe('mergeLatestBookData', () => {
  it('takes the newest day when this session never touched the class (stale tab)', () => {
    const loaded = [disc(null)];
    const mine = { disciplines: [disc(null)], showName: 'X' };
    const latest = { disciplines: [disc('2026-12-05')] };
    const { data, changed } = mergeLatestBookData(latest, mine, loaded);
    expect(changed).toBe(true);
    expect(data.disciplines[0].divisionDates.amateur).toBe('2026-12-05');
    expect(data.disciplines[0].divisionGos.amateur.go1Date).toBe('2026-12-05');
    expect(data.showName).toBe('X');
  });

  it('keeps this session\'s own change', () => {
    const loaded = [disc('2026-12-05')];
    const mine = { disciplines: [disc('2026-12-06')] };
    const latest = { disciplines: [disc('2026-12-07')] };
    const { data } = mergeLatestBookData(latest, mine, loaded);
    expect(data.disciplines[0].divisionDates.amateur).toBe('2026-12-06');
  });

  it('keeps a day this session cleared', () => {
    const loaded = [disc('2026-12-05')];
    const mine = { disciplines: [disc(null)] };
    const latest = { disciplines: [disc('2026-12-05')] };
    const { data, changed } = mergeLatestBookData(latest, mine, loaded);
    expect(changed).toBe(false);
    expect(data.disciplines[0].divisionDates.amateur).toBeUndefined();
  });

  it('keeps the pattern groups of this session', () => {
    const loaded = [disc(null)];
    const mine = { disciplines: [disc(null, { patternGroups: [{ id: 'g1' }] })] };
    const latest = { disciplines: [disc('2026-12-05')] };
    const { data } = mergeLatestBookData(latest, mine, loaded);
    expect(data.disciplines[0].patternGroups).toEqual([{ id: 'g1' }]);
  });

  it('always takes the newest syncBaseline', () => {
    const { data, changed } = mergeLatestBookData({ syncBaseline: { a: '1' } }, { disciplines: [], syncBaseline: { a: '0' } }, []);
    expect(changed).toBe(true);
    expect(data.syncBaseline).toEqual({ a: '1' });
  });

  it('does nothing when there is no newest copy', () => {
    const mine = { disciplines: [disc('2026-12-05')] };
    expect(mergeLatestBookData(null, mine, []).data).toBe(mine);
  });
});

describe('copyClassDayMaps', () => {
  it('copies day maps to matching disciplines only', () => {
    const out = copyClassDayMaps([disc('2026-12-05')], [disc(null, { patternGroups: [1] }), { id: 'other', name: 'Other' }]);
    expect(out[0].divisionDates.amateur).toBe('2026-12-05');
    expect(out[0].patternGroups).toEqual([1]);
    expect(out[1].divisionDates).toBeUndefined();
  });
});
