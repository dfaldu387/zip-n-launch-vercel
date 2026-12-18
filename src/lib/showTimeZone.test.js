import { describe, it, expect } from 'vitest';
import { isValidTimeZone, resolveShowTimeZone, formatInZone, zoneAbbreviation, zoneFriendlyName, COMMON_TIME_ZONES } from './showTimeZone';

describe('show time zone', () => {
    it('accepts real zones and rejects junk', () => {
        expect(isValidTimeZone('America/Los_Angeles')).toBe(true);
        expect(isValidTimeZone('Nope/Nowhere')).toBe(false);
        expect(isValidTimeZone('')).toBe(false);
        expect(isValidTimeZone(null)).toBe(false);
    });
    it('every common zone in the picker is valid', () => {
        COMMON_TIME_ZONES.forEach(z => expect(isValidTimeZone(z.id)).toBe(true));
    });
    it('uses the saved zone, else falls back to a valid one', () => {
        expect(resolveShowTimeZone({ showTimeZone: 'America/Chicago' })).toBe('America/Chicago');
        expect(isValidTimeZone(resolveShowTimeZone({}))).toBe(true);
        expect(isValidTimeZone(resolveShowTimeZone({ showTimeZone: 'junk' }))).toBe(true);
    });
    it('writes the same moment as the show\'s local time, with the zone name', () => {
        const iso = '2026-12-12T10:12:00Z'; // the UTC time that used to show up in emails
        expect(formatInZone(iso, 'America/Los_Angeles')).toBe('Dec 12, 2:12 AM PST');
        expect(formatInZone(iso, 'America/New_York')).toBe('Dec 12, 5:12 AM EST');
        expect(formatInZone(iso, 'America/Los_Angeles', { withZone: false })).toBe('Dec 12, 2:12 AM');
    });
    it('summer time uses the daylight name', () => {
        expect(zoneAbbreviation('America/Los_Angeles', new Date('2026-07-01T12:00:00Z'))).toBe('PDT');
        expect(zoneAbbreviation('America/Phoenix', new Date('2026-07-01T12:00:00Z'))).toBe('MST');
    });
    it('friendly zone names for the event page line', () => {
        expect(zoneFriendlyName('America/Los_Angeles')).toBe('Pacific Time');
        expect(zoneFriendlyName('America/Chicago')).toBe('Central Time');
        expect(zoneFriendlyName('America/Boise')).toBe('Boise');
        expect(zoneFriendlyName('junk')).toBe('');
    });
    it('a bad date never crashes the abbreviation', () => {
        expect(zoneAbbreviation('America/Los_Angeles', new Date('nope'))).toMatch(/P[SD]T|GMT/);
    });
    it('empty or bad time gives empty text, not a crash', () => {
        expect(formatInZone('not a date', 'America/Chicago')).toBe('');
    });
});
