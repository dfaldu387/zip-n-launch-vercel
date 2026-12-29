import { describe, it, expect } from 'vitest';
import { isScheduleComplete } from './classCompletion';

const disc = (over = {}) => ({ id: 'd', divisionOrder: ['a', 'b'], divisionDates: { a: '2026-12-05', b: '2026-12-06' }, ...over });

describe('isScheduleComplete (Schedule has no grouping)', () => {
    it('is complete when every picked division has a date, with no groups at all', () => {
        expect(isScheduleComplete([disc({ patternGroups: [] })])).toBe(true);
    });

    it('is not complete when a division has no date', () => {
        expect(isScheduleComplete([disc({ divisionDates: { a: '2026-12-05' } })])).toBe(false);
    });

    it('counts a Go date as a date', () => {
        const d = disc({ divisionDates: {}, divisionGos: { a: { hasGo2: false, go1Date: '2026-12-05', go2Date: null }, b: { hasGo2: false, go1Date: '2026-12-06', go2Date: null } } });
        expect(isScheduleComplete([d])).toBe(true);
    });

    it('is not complete with no divisions picked', () => {
        expect(isScheduleComplete([disc({ divisionOrder: [] })])).toBe(false);
        expect(isScheduleComplete([])).toBe(false);
    });

    it('Timed, Additional and score-sheet-only classes need dates too', () => {
        [{ discipline_group: 'timed' }, { discipline_group: 'additional' }, { pattern_type: 'scoresheet_only' }].forEach((kind) => {
            expect(isScheduleComplete([disc({ ...kind, divisionDates: {} })])).toBe(false);
            expect(isScheduleComplete([disc(kind)])).toBe(true);
        });
    });

    it('is not complete while a second go has no date', () => {
        const d = disc({ divisionGos: { a: { hasGo2: true, go1Date: '2026-12-05', go2Date: null } } });
        expect(isScheduleComplete([d])).toBe(false);
    });
});
