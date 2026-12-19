import { describe, it, expect } from 'vitest';
import { ensureRvSpots, clearRvSpots, addRvStackedSpots, sellableRvSpotCount } from '@/lib/rvAssignment';

// 3 per row, 7 spots: rows are [1 2 3] [4 5 6] [7]
const area = (extra = {}) => ensureRvSpots({ id: 'a', layoutCells: 7, layoutPerRow: 3, spots: [], ...extra });
const id = (n) => `a::spot::${n}`;

describe('clearRvSpots', () => {
    it('removes the last spots of the grid outright (no gaps)', () => {
        const a = area();
        const out = clearRvSpots(a, [id(7)]);
        expect(out.spots).toHaveLength(6);
        expect(out.spots.some(s => s.gap)).toBe(false);
    });

    it('closes a row up and pads its end with invisible gaps', () => {
        const a = area();
        const out = clearRvSpots(a, [id(2)]);
        expect(out.spots).toHaveLength(7);
        expect(out.spots[1].gap).toBeUndefined();
        expect(out.spots[2]).toMatchObject({ gap: true, type: 'empty' });
        expect(sellableRvSpotCount(out.spots)).toBe(6);
    });

    it('drops a row that is cleared completely, and moves later roadways up', () => {
        const a = area({ layoutRoadsAfter: [0, 1] });
        const out = clearRvSpots(a, [id(4), id(5), id(6)]);
        expect(out.spots).toHaveLength(4);
        expect(out.roadsAfter).toEqual([0]);
    });

    it('is refused when an exhibitor is on a picked spot', () => {
        const a = area();
        a.spots[1] = { ...a.spots[1], bookingId: 'b1' };
        expect(clearRvSpots(a, [id(2)])).toBeNull();
    });

    it('keeps bookings on the spots that stay', () => {
        const a = area();
        a.spots[2] = { ...a.spots[2], bookingId: 'b1' };
        const out = clearRvSpots(a, [id(1)]);
        expect(out.spots[1].bookingId).toBe('b1');
    });

    it('takes a spot stacked on a cleared spot with it', () => {
        const a = area();
        const stacked = ensureRvSpots({ ...a, layoutCells: 8, spots: addRvStackedSpots(a, [id(1)], 'below') });
        const out = clearRvSpots(stacked, [id(1)]);
        expect(out.spots.some(s => s.stackOf)).toBe(false);
    });

    it('returns null when nothing is picked', () => {
        expect(clearRvSpots(area(), [])).toBeNull();
    });
});

import { rvRowCells, addRvRow } from '@/lib/rvAssignment';

describe('turned spots and spare gaps', () => {
    const gap = () => ({ bookingId: null, type: 'empty', gap: true });
    it('a sideways spot uses up one invisible gap at the end of its row', () => {
        const a = area({ layoutCells: 6 });
        const spots = [...a.spots.slice(0, 3), a.spots[3], a.spots[4], a.spots[5]];
        spots[0] = { ...spots[0], rotation: 90 };
        spots[2] = gap();
        const rows = rvRowCells(spots, 3);
        expect(rows[0]).toHaveLength(2);
        expect(rows[1]).toHaveLength(3);
    });

    it('leaves a row alone when it has no gaps to give up', () => {
        const spots = area({ layoutCells: 6 }).spots.map((s, i) => (i === 0 ? { ...s, rotation: 90 } : s));
        expect(rvRowCells(spots, 3)[0]).toHaveLength(3);
    });

    it('never gives up a gap that is not at the end by taking a real spot', () => {
        const spots = area({ layoutCells: 3 }).spots.map((s, i) => (i === 0 ? { ...s, rotation: 90 } : s));
        expect(rvRowCells(spots, 3)[0].map(c => !!c[0].gap)).toEqual([false, false, false]);
    });

    it('a new row copies the turns of the row beside it', () => {
        const a = area({ layoutCells: 6 });
        a.spots = a.spots.map((s, i) => (i >= 3 ? { ...s, rotation: i === 4 ? 90 : 0 } : s));
        const out = addRvRow(a, 'bottom');
        expect(out.spots).toHaveLength(9);
        expect(out.spots[7].rotation).toBe(90);
        expect(out.spots[6].rotation).toBeUndefined();
    });
});

describe('new row beside a short last row', () => {
    it('each new spot copies the spot directly above it', () => {
        // rows: [1 2 3] [4 5]  - spot 5 is sideways
        const a = area({ layoutCells: 5 });
        a.spots = a.spots.map((s, i) => (i === 4 ? { ...s, rotation: 90 } : s));
        const out = addRvRow(a, 'bottom');
        expect(out.spots).toHaveLength(8);
        // new spots sit in positions 6, 7, 8; position 8 is below spot 5
        expect(out.spots[7].rotation).toBe(90);
        expect(out.spots[5].rotation).toBeUndefined();
        expect(out.spots[6].rotation).toBeUndefined();
    });
});
