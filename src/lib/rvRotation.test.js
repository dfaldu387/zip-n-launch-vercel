import { describe, it, expect } from 'vitest';
import {
    ensureRvSpots, setRvSpotRotation, rvSpotFootprint, normalizeRvRotation,
    copyRvLayout, addRvRow, addRvColumn, assignRvSpotToBooking, rvSpotsHaveRotation,
} from './rvAssignment';
import { extractRvLayout, applyRvLayout } from './savedRvLayouts';

const area = (extra = {}) => ({ id: 'a1', name: 'Lot D', spotCount: 6, layoutPerRow: 3, campingTypes: [{ id: 't1', label: 'Full', count: 6 }], ...extra });
const withSpots = (a, spots) => ({ ...a, spots });

describe('RV spot rotation', () => {
    it('only allows 0, 90, 45 and -45; anything else is upright', () => {
        expect([0, 90, 45, -45, 30, 'x', null].map(normalizeRvRotation)).toEqual([0, 90, 45, -45, 0, 0, 0]);
    });

    it('turns one spot and leaves the rest alone', () => {
        const a = area();
        const next = setRvSpotRotation(a, 'a1::spot::2', 90);
        expect(next.map(s => s.rotation)).toEqual([undefined, 90, undefined, undefined, undefined, undefined]);
    });

    it('turns many spots at once', () => {
        const next = setRvSpotRotation(area(), ['a1::spot::1', 'a1::spot::3'], -45);
        expect(next.filter(s => s.rotation === -45).map(s => s.id)).toEqual(['a1::spot::1', 'a1::spot::3']);
    });

    it('stores upright as no field, so old layouts are unchanged', () => {
        const turned = withSpots(area(), setRvSpotRotation(area(), 'a1::spot::1', 45));
        const back = setRvSpotRotation(turned, 'a1::spot::1', 0);
        expect('rotation' in back[0]).toBe(false);
        expect(ensureRvSpots(area()).spots.every(s => !('rotation' in s))).toBe(true);
    });

    it('returns null for an unknown spot', () => {
        expect(setRvSpotRotation(area(), 'nope', 90)).toBeNull();
    });

    it('keeps number, type and booking, even on a booked spot', () => {
        const a = ensureRvSpots(area());
        const booked = assignRvSpotToBooking([a], 'a1::spot::1', 'b1')[0];
        const next = setRvSpotRotation(booked, 'a1::spot::1', 90);
        expect(next[0]).toMatchObject({ number: 'R1', bookingId: 'b1', rotation: 90 });
    });

    it('footprint: upright 1x2, sideways 2x1, diagonal keeps upright', () => {
        expect(rvSpotFootprint({})).toEqual({ w: 1, h: 2 });
        expect(rvSpotFootprint({ rotation: 90 })).toEqual({ w: 2, h: 1 });
        expect(rvSpotFootprint({ rotation: 45 })).toEqual({ w: 1, h: 2 });
        expect(rvSpotFootprint({ rotation: -45 })).toEqual({ w: 1, h: 2 });
    });

    it('survives adding a row and a column', () => {
        const a = withSpots(area(), setRvSpotRotation(area(), 'a1::spot::1', 90));
        const rowTop = addRvRow(a, 'top');
        expect(rowTop.spots[3].rotation).toBe(90); // pushed down one row of 3
        const colLeft = addRvColumn(a, 'left');
        expect(colLeft.spots[1].rotation).toBe(90); // pushed right by one
    });

    it('copy-layout carries rotation from the source and clears the target\'s old one', () => {
        const src = withSpots(area(), setRvSpotRotation(area(), 'a1::spot::2', 45));
        const tgtBase = area({ id: 'a2' });
        const tgt = withSpots(tgtBase, setRvSpotRotation(tgtBase, 'a2::spot::1', 90));
        const out = copyRvLayout(src, tgt).spots;
        expect(out[0].rotation).toBeUndefined();
        expect(out[1].rotation).toBe(45);
    });

    it('saved layouts keep rotation', () => {
        const a = withSpots(area(), setRvSpotRotation(area(), 'a1::spot::3', -45));
        const layout = extractRvLayout(a);
        expect(layout.cells[2].rotation).toBe(-45);
        expect('rotation' in layout.cells[0]).toBe(false);
        const patch = applyRvLayout(area({ id: 'z' }), layout, (i) => `t${i}`);
        expect(patch.spots[2].rotation).toBe(-45);
        expect('rotation' in patch.spots[0]).toBe(false);
    });

    it('knows when an area has any turned spot (charts use free rows only then)', () => {
        expect(rvSpotsHaveRotation([])).toBe(false);
        expect(rvSpotsHaveRotation(undefined)).toBe(false);
        expect(rvSpotsHaveRotation([{ id: 'a' }, { id: 'b', rotation: 0 }])).toBe(false);
        expect(rvSpotsHaveRotation([{ id: 'a' }, { id: 'b', rotation: 90 }])).toBe(true);
        expect(rvSpotsHaveRotation([{ rotation: -45 }])).toBe(true);
    });
});

import { nextRvRotation, rvTiltStyle, rvTiltDeg } from './rvAssignment';
describe('RV spot rotation cycle and tilt', () => {
    it('each click goes upright -> sideways -> 45 -> -45 -> upright', () => {
        expect([0, 90, 45, -45].map(nextRvRotation)).toEqual([90, 45, -45, 0]);
        expect(nextRvRotation(undefined)).toBe(90);
        expect(nextRvRotation('junk')).toBe(90);
    });
    it('only 45 and -45 are tilted; upright and sideways are not', () => {
        expect(rvTiltDeg({})).toBe(0);
        expect(rvTiltDeg({ rotation: 90 })).toBe(0);
        expect(rvTiltDeg({ rotation: 45 })).toBe(45);
        expect(rvTiltDeg({ rotation: -45 })).toBe(-45);
        expect(rvTiltStyle({ rotation: 90 })).toBeNull();
        expect(rvTiltStyle({ rotation: -45 }).transform).toContain('rotate(-45deg)');
    });
});
