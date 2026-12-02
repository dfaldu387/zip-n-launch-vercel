import { describe, it, expect } from 'vitest';
import { attachSchedule, resultForClass } from './awardsSchedule';

// Schedule: #1 Reining Open Junior, then #2 Trail Open Junior (Trail is first in the show structure).
const pd = {
    disciplines: [
        { id: 't', name: 'Trail', divisionOrder: ['AQHA-Open - Open Junior'] },
        { id: 'r', name: 'Reining', divisionOrder: ['AQHA-Open - Open Junior'] },
    ],
    showBill: { days: [{ id: 'd1', label: 'Sat', arenas: [{ id: 'a1', name: 'Main', items: [
        { id: 'item-r', type: 'classBox', number: 1, title: 'Reining Open - Open Junior', classes: ['r::AQHA-Open - Open Junior'] },
        { id: 'item-t', type: 'classBox', number: 2, title: 'Trail Open - Open Junior', classes: ['t::AQHA-Open - Open Junior'] },
    ] }] }] },
};
const cls = (discipline, name = 'Open Junior') => ({ id: 'AQHA-Open - Open Junior', name, discipline, source: 'structure' });

describe('Awards follow the Schedule', () => {
    it('adds the Schedule class number and sorts in Schedule order', () => {
        const out = attachSchedule(pd, [cls('Trail'), cls('Reining')]);
        expect(out.map((c) => c.discipline)).toEqual(['Reining', 'Trail']);
        expect(out.map((c) => c.classNumber)).toEqual([1, 2]);
        expect(out.map((c) => c.itemId)).toEqual(['item-r', 'item-t']);
    });

    it('puts a class that is not scheduled last with no number', () => {
        const out = attachSchedule(pd, [cls('Barrels'), cls('Trail')]);
        expect(out.map((c) => c.discipline)).toEqual(['Trail', 'Barrels']);
        expect(out[1].classNumber).toBeNull();
        expect(out[1].itemId).toBeNull();
    });

    it('without a Schedule keeps the order and gives no numbers', () => {
        const out = attachSchedule({ disciplines: pd.disciplines }, [cls('Trail'), cls('Reining')]);
        expect(out.map((c) => c.discipline)).toEqual(['Trail', 'Reining']);
        expect(out.every((c) => c.classNumber === null)).toBe(true);
    });

    it('keeps the saved award key (id) unchanged', () => {
        expect(attachSchedule(pd, [cls('Trail')])[0].id).toBe('AQHA-Open - Open Junior');
    });

    it('a class that already is a Schedule box keeps its number', () => {
        const out = attachSchedule(pd, [{ id: 'item-t', name: 'Trail Open - Open Junior', discipline: 'Main', source: 'showBill' }]);
        expect(out[0]).toMatchObject({ itemId: 'item-t', classNumber: 2 });
    });
});

describe('resultForClass', () => {
    const results = { 'item-r': { status: 'final', className: 'Reining Open - Open Junior', entries: [] }, other: { className: 'Open Junior', entries: [] } };

    it('finds the result by Schedule box first', () => {
        expect(resultForClass(results, { id: 'x', itemId: 'item-r', name: 'Open Junior' })).toBe(results['item-r']);
    });

    it('falls back to the old id and name match', () => {
        expect(resultForClass(results, { id: 'other', name: 'zzz' })).toBe(results.other);
        expect(resultForClass(results, { id: 'q', name: 'Open Junior' })).toBe(results.other);
    });

    it('returns null when nothing matches', () => {
        expect(resultForClass(results, { id: 'q', name: 'nope' })).toBeNull();
        expect(resultForClass(null, { id: 'q' })).toBeNull();
    });
});

import { migrateClassAwards } from './awardsSchedule';

describe('migrateClassAwards (awards keyed per discipline)', () => {
    const awards = (winner = '') => [{ id: 'a1', placement: '1st', winner }, { id: 'a2', placement: '2nd', winner: '' }];
    const c = (disc, id = 'AQHA-Amateur') => ({ id, key: `${disc}::${id}`, name: 'Amateur', discipline: disc });

    it('copies an old shared set to every class and clears winners (we cannot know whose they were)', () => {
        const out = migrateClassAwards({ 'AQHA-Amateur': awards('Sam') }, [c('sh'), c('wr')]);
        expect(Object.keys(out).sort()).toEqual(['sh::AQHA-Amateur', 'wr::AQHA-Amateur']);
        expect(out['sh::AQHA-Amateur'].map((a) => a.winner)).toEqual(['', '']);
        // each copy has its own award ids
        expect(out['sh::AQHA-Amateur'][0].id).not.toBe(out['wr::AQHA-Amateur'][0].id);
    });

    it('keeps the winner when only one class used the old key', () => {
        const out = migrateClassAwards({ 'AQHA-Amateur': awards('Sam') }, [c('sh')]);
        expect(out['sh::AQHA-Amateur'][0]).toMatchObject({ id: 'a1', winner: 'Sam' });
    });

    it('a new key already saved wins over the old key', () => {
        const out = migrateClassAwards({ 'AQHA-Amateur': awards('Old'), 'sh::AQHA-Amateur': awards('New') }, [c('sh')]);
        expect(out['sh::AQHA-Amateur'][0].winner).toBe('New');
    });

    it('keeps old keys no class uses any more, and handles an empty save', () => {
        const out = migrateClassAwards({ 'AQHA-Gone': awards('Z') }, [c('sh')]);
        expect(out['AQHA-Gone']).toBeDefined();
        expect(migrateClassAwards(null, [c('sh')])).toEqual({});
    });

    it('classes without a discipline id keep the plain key and are untouched', () => {
        const plain = { id: 'item-1', key: 'item-1', name: 'x' };
        expect(migrateClassAwards({ 'item-1': awards('S') }, [plain])['item-1'][0].winner).toBe('S');
    });
});
