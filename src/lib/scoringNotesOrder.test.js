import { describe, it, expect } from 'vitest';
import { sortByPlaceOrder, reorderPlaces } from './scoringNotesOrder';

const e = (id, work_order, place_order) => ({ id, work_order, place_order });

describe('sortByPlaceOrder', () => {
  it('sorts by place, then puts unplaced horses last in the order they were added', () => {
    const out = sortByPlaceOrder([e('c', 3, null), e('b', 2, 1), e('a', 1, 2), e('d', 4, null)]);
    expect(out.map((x) => x.id)).toEqual(['b', 'a', 'c', 'd']);
  });
  it('handles an empty list', () => {
    expect(sortByPlaceOrder(null)).toEqual([]);
  });
});

describe('reorderPlaces', () => {
  it('numbers 1..n and reports only the rows that changed', () => {
    const { next, changes } = reorderPlaces([e('b', 2, 2), e('a', 1, 1), e('c', 3, 3)]);
    expect(next.map((x) => x.place_order)).toEqual([1, 2, 3]);
    expect(changes).toEqual([{ id: 'b', place_order: 1 }, { id: 'a', place_order: 2 }]);
  });
  it('gives places to horses that had none', () => {
    const { changes } = reorderPlaces([e('a', 1, 1), e('b', 2, null)]);
    expect(changes).toEqual([{ id: 'b', place_order: 2 }]);
  });
});

import { movePlacing, splitPlaced, UNPLACED_ZONE, PLACED_ZONE } from './scoringNotesOrder';

describe('movePlacing (Unplaced list)', () => {
  const list = () => [e('a', 1, 1), e('b', 2, 2), e('c', 3, null), e('d', 4, null)];
  it('splits placed and unplaced', () => {
    const s = splitPlaced(list());
    expect(s.placed.map((x) => x.id)).toEqual(['a', 'b']);
    expect(s.unplaced.map((x) => x.id)).toEqual(['c', 'd']);
  });
  it('unplaced dropped on a placed box takes its spot', () => {
    const r = movePlacing(list(), 'c', 'a');
    expect(r.next.filter((x) => x.place_order).sort((x, y) => x.place_order - y.place_order).map((x) => x.id)).toEqual(['c', 'a', 'b']);
  });
  it('unplaced dropped on the empty zone goes last', () => {
    const r = movePlacing(list(), 'c', PLACED_ZONE);
    expect(r.changes).toEqual([{ id: 'c', place_order: 3 }]);
  });
  it('placed dropped on Unplaced loses its place and the rest close up', () => {
    const r = movePlacing(list(), 'a', UNPLACED_ZONE);
    expect(r.changes).toEqual([{ id: 'b', place_order: 1 }, { id: 'a', place_order: null }]);
  });
  it('unplaced to unplaced does nothing', () => {
    expect(movePlacing(list(), 'c', 'd')).toBeNull();
  });
});
