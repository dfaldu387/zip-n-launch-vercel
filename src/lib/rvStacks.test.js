import { describe, it, expect } from 'vitest';
import { ensureRvSpots, addRvStackedSpots, rvRowCells, addRvColumn, removeRvRow } from '@/lib/rvAssignment';

const area = () => ({ id: 'a', layoutCells: 6, layoutPerRow: 3, spots: [] });

describe('stacked RV spots', () => {
  it('adds spots at the end with the next free numbers and keeps old numbers', () => {
    const a = area();
    const before = ensureRvSpots(a).spots.map(s => s.number);
    const next = addRvStackedSpots(a, ['a::spot::2', 'a::spot::3'], 'below');
    expect(next.map(s => s.number).slice(0, 6)).toEqual(before);
    expect(next.slice(6).map(s => s.number)).toEqual(['R7', 'R8']);
    expect(next[6]).toMatchObject({ stackOf: 'a::spot::2', stackDir: 'below' });
  });
  it('keeps rows to the base spots and groups stacked ones into their cell', () => {
    const a = area();
    const spots = addRvStackedSpots(a, ['a::spot::2'], 'below');
    const rows = rvRowCells(spots, 3);
    expect(rows).toHaveLength(2);
    expect(rows[0][1].map(s => s.id)).toEqual(['a::spot::2', 'a::spot::7']);
  });
  it('survives a new column (re-keys the parent)', () => {
    const a = area();
    const spots = addRvStackedSpots(a, ['a::spot::4'], 'beside');
    const grown = addRvColumn({ ...a, layoutCells: spots.length, spots }, 'left');
    const extra = grown.spots.find(s => s.stackOf);
    // spot 4 moves from position 4 to 5 (one blank added in front of row 2 and one in row 1)
    expect(extra.stackOf).toBe('a::spot::6');
  });
  it('refuses to remove a row when a booked stacked spot would be lost', () => {
    const a = area();
    const spots = addRvStackedSpots(a, ['a::spot::4'], 'below').map(s => (s.stackOf ? { ...s, bookingId: 'b1' } : s));
    expect(removeRvRow({ ...a, layoutCells: spots.length, spots }, 'bottom')).toBeNull();
  });
});
