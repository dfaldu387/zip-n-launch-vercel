import { describe, it, expect } from 'vitest';
import { rankEntries } from '@/lib/scoreMath';
import { rankByTime } from '@/lib/scoringTime';
import { manualStep, tieGroups, moveInGroup } from '@/lib/manualTies';

const e = (key, total) => ({ key, total, status: 'ok', penaltyTotal: 0, scores: [] });

describe('manual tiebreaker', () => {
  it('without it, equal totals share a placing', () => {
    const r = rankEntries([e('a', 70), e('b', 70), e('c', 60)], []);
    expect(r.map((x) => x.placing)).toEqual([1, 1, 3]);
  });

  it('settles a tie by the hand-set order', () => {
    const r = rankEntries([e('a', 70), e('b', 70), e('c', 60)], [manualStep(['b', 'a'])]);
    expect(r.map((x) => [x.key, x.placing])).toEqual([['b', 1], ['a', 2], ['c', 3]]);
  });

  it('never moves a horse past one with a higher total', () => {
    const r = rankEntries([e('a', 60), e('b', 70)], [manualStep(['a', 'b'])]);
    expect(r.map((x) => x.key)).toEqual(['b', 'a']);
  });

  it('horses not in the list stay tied', () => {
    const r = rankEntries([e('a', 70), e('b', 70)], [manualStep([])]);
    expect(r.map((x) => x.placing)).toEqual([1, 1]);
  });

  it('time class: equal times follow the manual order', () => {
    const entries = [
      { id: 'a', time_seconds: 17, work_order: 1 },
      { id: 'b', time_seconds: 17, work_order: 2 },
    ];
    expect(rankByTime(entries, {}, []).ranked.map((x) => x.placing)).toEqual([1, 1]);
    const r = rankByTime(entries, {}, ['b', 'a']).ranked;
    expect(r.map((x) => [x.id, x.placing])).toEqual([['b', 1], ['a', 2]]);
  });

  it('tieGroups lists only tied groups, in manual order, and moveInGroup swaps', () => {
    const ranked = [{ id: 'a', placing: 1 }, { id: 'b', placing: 1 }, { id: 'c', placing: 3 }];
    const groups = tieGroups(ranked, [], (x) => ({ id: x.id, label: x.id }));
    expect(groups).toHaveLength(1);
    expect(groups[0].members.map((m) => m.id)).toEqual(['a', 'b']);
    const order = moveInGroup([], groups[0], 'a', 1);
    expect(order).toEqual(['b', 'a']);
    expect(tieGroups(ranked, order, (x) => ({ id: x.id, label: x.id }))[0].members.map((m) => m.id)).toEqual(['b', 'a']);
  });
});
