import { describe, it, expect } from 'vitest';
import { classesOffDay, shortDay } from './layoutDayCheck';

describe('Schedule Layout day warning', () => {
    const cls = (name, date) => ({
        name,
        divisionId: 'a',
        discipline: { divisionOrder: ['a'], divisionDates: date ? { a: date } : {}, divisionGos: date ? { a: { hasGo2: false, go1Date: date, go2Date: null } } : {} },
    });

    it('flags a class dated for another day than the box', () => {
        expect(classesOffDay([cls('Amateur', '2026-12-06')], '2026-12-05')).toEqual([{ name: 'Amateur', dates: ['2026-12-06'] }]);
    });

    it('does not flag a class on its own day', () => {
        expect(classesOffDay([cls('Amateur', '2026-12-05')], '2026-12-05')).toEqual([]);
    });

    it('does not flag a class with no date, or a box with no day', () => {
        expect(classesOffDay([cls('Amateur', null)], '2026-12-05')).toEqual([]);
        expect(classesOffDay([cls('Amateur', '2026-12-06')], null)).toEqual([]);
    });

    it('formats a short day', () => {
        expect(shortDay('2026-12-06')).toBe('Sun, Dec 6');
    });
});
