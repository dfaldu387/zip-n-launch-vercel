import { describe, it, expect } from 'vitest';
import { findPatternIdForRow, fetchPatternManeuvers, maneuversForRow } from './scoringPatternManeuvers';

const book = (selections, groups) => ({
    disciplines: [
        { id: 'sh', name: 'Showmanship', patternGroups: groups || [
            { id: 'g1', divisions: [{ id: 'amateur', division: 'Amateur', assocId: 'AQHA' }, { id: 'select', division: 'Amateur Select', assocId: 'AQHA' }] },
            { id: 'g2', divisions: [{ id: 'youth', division: 'Youth 18 & Under', assocId: 'AQHA' }] },
        ] },
        { id: 'wr', name: 'Western Riding', patternGroups: [{ id: 'g1', divisions: [{ id: 'amateur', division: 'Amateur', assocId: 'AQHA' }] }] },
    ],
    patternSelections: selections,
});
const row = (over = {}) => ({ disciplineId: 'sh', disciplineName: 'Showmanship', divisionName: 'Amateur', associationId: 'AQHA', goNumber: null, ...over });

describe('findPatternIdForRow', () => {
    it('finds the pattern chosen for the group that holds the class', () => {
        const b = book({ sh: { g1: { AQHA: { patternId: 11 } }, g2: { AQHA: { patternId: 22 } } } });
        expect(findPatternIdForRow(b, row())).toBe(11);
        expect(findPatternIdForRow(b, row({ divisionName: 'Amateur Select' }))).toBe(11);
        expect(findPatternIdForRow(b, row({ divisionName: 'Youth 18 & Under' }))).toBe(22);
    });

    it('uses the discipline id first (the same class name exists in two disciplines)', () => {
        const b = book({ sh: { g1: { AQHA: { patternId: 11 } } }, wr: { g1: { AQHA: { patternId: 99 } } } });
        expect(findPatternIdForRow(b, row({ disciplineId: 'wr', disciplineName: 'Western Riding' }))).toBe(99);
        expect(findPatternIdForRow(b, row())).toBe(11);
    });

    it('also reads selections keyed by group number and the old single-value shape', () => {
        expect(findPatternIdForRow(book({ sh: { 0: { patternId: 5 } } }), row())).toBe(5);
        expect(findPatternIdForRow(book({ sh: { g1: { patternId: 6 } } }), row())).toBe(6);
        expect(findPatternIdForRow(book({ sh: { g1: 7 } }), row())).toBe(7);
    });

    it('returns null when no pattern is chosen, the class is not in a group, or the pick is judge-assigned', () => {
        expect(findPatternIdForRow(book({ sh: {} }), row())).toBeNull();
        expect(findPatternIdForRow(book({ sh: { g1: { AQHA: { patternId: 11 } } } }), row({ divisionName: 'Open' }))).toBeNull();
        expect(findPatternIdForRow(book({ sh: { g1: { AQHA: { type: 'judgeAssigned', judgeName: 'Sam' } } } }), row())).toBeNull();
        expect(findPatternIdForRow(null, row())).toBeNull();
    });

    it('does not leak another association\'s pattern', () => {
        const b = book({ sh: { g1: { APHA: { patternId: 33 } } } });
        expect(findPatternIdForRow(b, row())).toBeNull();
    });

    it('keeps Go 1 and Go 2 apart', () => {
        const groups = [
            { id: 'g1', divisions: [{ id: 'a-go1', baseId: 'a', division: 'Open', goNumber: 1, assocId: 'AQHA' }] },
            { id: 'g2', divisions: [{ id: 'a-go2', baseId: 'a', division: 'Open', goNumber: 2, assocId: 'AQHA' }] },
        ];
        const b = book({ sh: { g1: { AQHA: { patternId: 1 } }, g2: { AQHA: { patternId: 2 } } } }, groups);
        expect(findPatternIdForRow(b, row({ divisionName: 'Open', goNumber: 2 }))).toBe(2);
        expect(findPatternIdForRow(b, row({ divisionName: 'Open', goNumber: 1 }))).toBe(1);
    });
});

describe('fetchPatternManeuvers', () => {
    const fake = (data, error = null) => ({
        from: () => ({ select: () => ({ eq: () => ({ order: async () => ({ data, error }) }) }) }),
    });

    it('returns the step wording in order', async () => {
        const s = fake([{ step_no: 1, instruction: ' Walk to the cone ' }, { step_no: 2, instruction: 'Set up' }]);
        expect(await fetchPatternManeuvers(s, 5)).toEqual(['Walk to the cone', 'Set up']);
    });

    it('returns null for original (op:) patterns, no id, no rows or an error', async () => {
        expect(await fetchPatternManeuvers(fake([]), 'op:abc')).toBeNull();
        expect(await fetchPatternManeuvers(fake([]), null)).toBeNull();
        expect(await fetchPatternManeuvers(fake([]), 5)).toBeNull();
        expect(await fetchPatternManeuvers(fake(null, new Error('x')), 5)).toBeNull();
    });
});

describe('maneuversForRow', () => {
    it('goes from the row to the pattern steps', async () => {
        const s = { from: () => ({ select: () => ({ eq: () => ({ order: async () => ({ data: [{ step_no: 1, instruction: 'Walk' }], error: null }) }) }) }) };
        const b = book({ sh: { g1: { AQHA: { patternId: 11 } } } });
        expect(await maneuversForRow(s, b, row())).toEqual(['Walk']);
        expect(await maneuversForRow(s, book({ sh: {} }), row())).toBeNull();
    });
});
