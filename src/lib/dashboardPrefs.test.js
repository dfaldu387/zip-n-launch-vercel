import { describe, it, expect } from 'vitest';
import { emptyPrefs, normalizePrefs, toggleAdded, toggleFavorite, moveKey } from './dashboardPrefs';

describe('dashboardPrefs', () => {
  it('normalizes bad data to an empty setup', () => {
    expect(normalizePrefs(null)).toEqual(emptyPrefs());
    expect(normalizePrefs({ added: 'x', favorites: 5 })).toEqual(emptyPrefs());
  });

  it('removes duplicates and favorites that are not on the dashboard', () => {
    const p = normalizePrefs({ added: ['a', 'a', 'b'], favorites: ['b', 'zzz'] });
    expect(p.added).toEqual(['a', 'b']);
    expect(p.favorites).toEqual(['b']);
  });

  it('adding then removing a tool also clears its favorite', () => {
    let p = toggleAdded(emptyPrefs(), 'housing');
    p = toggleFavorite(p, 'housing');
    expect(p.favorites).toEqual(['housing']);
    p = toggleAdded(p, 'housing');
    expect(p.added).toEqual([]);
    expect(p.favorites).toEqual([]);
  });

  it('cannot favorite a tool that is not on the dashboard', () => {
    expect(toggleFavorite(emptyPrefs(), 'housing').favorites).toEqual([]);
  });

  it('moves keys up and down, and stops at the ends', () => {
    expect(moveKey(['a', 'b', 'c'], 'b', -1)).toEqual(['b', 'a', 'c']);
    expect(moveKey(['a', 'b', 'c'], 'c', 1)).toEqual(['a', 'b', 'c']);
    expect(moveKey(['a', 'b', 'c'], 'a', -1)).toEqual(['a', 'b', 'c']);
  });
});

import { orderTools, orderBuckets, moveTool, moveBucket } from './dashboardPrefs';

describe('dashboardPrefs ordering', () => {
  const base = { added: ['a', 'b', 'c'], favorites: [], toolOrder: {}, bucketOrder: [] };

  it('puts favorites first, then the saved order, then unsaved tools', () => {
    const p = { ...base, favorites: ['c'], toolOrder: { B1: ['b', 'a'] } };
    expect(orderTools(['a', 'b', 'c'], p, 'B1')).toEqual(['c', 'b', 'a']);
  });

  it('moves a tool inside its group only', () => {
    const p = { ...base, favorites: ['a'] };
    const shown = orderTools(['a', 'b', 'c'], p, 'B1'); // a, b, c
    expect(moveTool(p, 'B1', shown, 'b', -1)).toBe(p); // would pass a favorite
    const moved = moveTool(p, 'B1', shown, 'c', -1);
    expect(orderTools(['a', 'b', 'c'], moved, 'B1')).toEqual(['a', 'c', 'b']);
  });

  it('orders and moves buckets', () => {
    expect(orderBuckets(['X', 'Y', 'Z'], { bucketOrder: ['Z'] })).toEqual(['Z', 'X', 'Y']);
    const moved = moveBucket(base, ['X', 'Y', 'Z'], 'Z', -1);
    expect(orderBuckets(['X', 'Y', 'Z'], moved)).toEqual(['X', 'Z', 'Y']);
  });
});
