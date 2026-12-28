import { describe, it, expect } from 'vitest';
import { getAllClassItems, renumberShowBill, syncGoClasses, compareClassNumbers } from './showBillUtils';
import {
    getClassTag, getBoxTag, syncShowBill, moveArena, orderShowBillArenas,
    editLine, editClassLine, setCustomNumber, clearCustomNumbers, countCustomNumbers,
} from './scheduleLines';

const associations = [{
    id: 'AHA', abbreviation: 'AHA',
    sub_association_info: { types: [{ id: 'pure', name: 'Pure Bred' }, { id: 'half', name: 'Half-Bred' }] },
}];
const discipline = (id, subType, extra = {}) => ({
    id, name: 'Trail', association_id: 'AHA', sub_association_type: subType,
    divisionOrder: ['AHA-Open', 'AHA-Novice'], ...extra,
});
const box = (id, classes, title, extra = {}) => ({ type: 'classBox', id, number: 0, title, classes, ...extra });
const show = (items, extra = {}) => ({
    disciplines: [discipline('d1', 'pure'), discipline('d2', 'half')],
    showBill: renumberShowBill({
        days: [{ id: 'day1', date: '2027-02-18', arenas: [{ id: 'a1', name: 'One', items }, { id: 'a2', name: 'Two', items: [] }] }],
        settings: {},
    }),
    ...extra,
});
const items = (bill) => bill.days[0].arenas.flatMap(a => a.items);
const basic = () => [
    box('b1', ['d1::AHA-Open'], 'Trail Open'),
    box('b2', ['d2::AHA-Open'], 'Trail Open'),
    box('b3', ['d1::AHA-Novice'], 'Trail Novice'),
];

describe('sub-type tag', () => {
    const s = show(basic());
    const all = getAllClassItems(s);

    it('tells Pure Bred and Half-Bred apart', () => {
        expect(getClassTag(all.find(c => c.id === 'd1::AHA-Open'), associations)).toBe('AHA Pure Bred');
        expect(getBoxTag(items(s.showBill)[1], all, associations)).toBe('AHA Half-Bred');
    });

    it('is saved on the box for the public page, and only once', () => {
        const next = syncShowBill(s, associations);
        expect(items(next).map(i => i.tag)).toEqual(['AHA Pure Bred', 'AHA Half-Bred', 'AHA Pure Bred']);
        expect(syncShowBill({ ...s, showBill: next }, associations)).toBe(next);
    });

    it('is not saved for disciplines without a sub-type', () => {
        const plain = { ...s, disciplines: [discipline('d1', null), discipline('d2', null)] };
        expect(syncShowBill(plain, associations)).toBe(plain.showBill);
    });
});

describe('typed-over lines', () => {
    it('prints exactly what was typed, and clearing brings the automatic line back', () => {
        const s = show(basic());
        const all = getAllClassItems(s);
        const typed = editLine(s.showBill, 'b1', 'Trail Open - AHA Pure & Half', all);
        expect(items(typed)[0]).toMatchObject({ title: 'Trail Open - AHA Pure & Half', noTag: true });
        expect(getBoxTag(items(typed)[0], all, associations)).toBe('');
        const reset = editLine(typed, 'b1', '  ', all);
        expect(items(reset)[0].title).toBe('Trail Open');
        expect(items(reset)[0].noTag).toBeUndefined();
    });

    it('is not relabelled when a second go is switched on', () => {
        const s = show(basic());
        const typed = editLine(s.showBill, 'b1', 'Trail Open', getAllClassItems(s));
        const twoGo = { ...s, disciplines: [discipline('d1', 'pure', { divisionGos: { 'AHA-Open': { hasGo2: true } } }), s.disciplines[1]] };
        expect(items(syncGoClasses(typed, getAllClassItems(twoGo)))[0].title).toBe('Trail Open');
    });

    it('keeps a typed name for one class of a grouped box', () => {
        const s = show([box('g', ['d1::AHA-Open', 'd1::AHA-Novice'], 'Combined')]);
        const next = editClassLine(s.showBill, 'g', 'd1::AHA-Novice', 'Novice riders');
        expect(items(next)[0].classLabels).toEqual({ 'd1::AHA-Novice': 'Novice riders' });
        expect(items(editClassLine(next, 'g', 'd1::AHA-Novice', ''))[0].classLabels).toEqual({});
    });
});

describe('go names', () => {
    const two = (goNaming) => ({
        goNaming,
        disciplines: [discipline('d1', null, { divisionOrder: ['AHA-Open'], divisionGos: { 'AHA-Open': { hasGo2: true } } })],
    });

    it('uses the names chosen for the show', () => {
        expect(getAllClassItems(two('prelim-finals')).map(c => c.name)).toEqual(['Trail Open (Prelims)', 'Trail Open (Finals)']);
        expect(getAllClassItems(two('prelim-championship'))[1].name).toBe('Trail Open (Championship)');
        expect(getAllClassItems(two(undefined))[0].name).toBe('Trail Open (Go 1)');
    });

    it('renames boxes already placed when the choice changes', () => {
        const bill = { days: [{ id: 'x', arenas: [{ id: 'a', items: [box('b', ['d1::AHA-Open'], 'Trail Open (Go 1)')] }] }] };
        expect(syncGoClasses(bill, getAllClassItems(two('prelim-finals'))).days[0].arenas[0].items[0].title).toBe('Trail Open (Prelims)');
    });
});

describe('custom numbers', () => {
    const numbers = (bill) => items(bill).map(i => i.number);

    it('carry on from the typed number, and can be cleared', () => {
        const s = show(basic());
        expect(numbers(s.showBill)).toEqual([1, 2, 3]);
        const at100 = setCustomNumber(s.showBill, 'b1', '100');
        expect(numbers(at100)).toEqual([100, 101, 102]);
        const mixed = setCustomNumber(at100, 'b2', '12A');
        expect(numbers(mixed)).toEqual([100, '12A', 13]);
        expect(countCustomNumbers(mixed)).toBe(2);
        expect(numbers(clearCustomNumbers(mixed))).toEqual([1, 2, 3]);
        expect(numbers(setCustomNumber(at100, 'b1', ''))).toEqual([1, 2, 3]);
    });

    it('sorts numbers with letters, missing ones last', () => {
        expect([13, null, '12A', 2].sort(compareClassNumbers)).toEqual([2, '12A', 13, null]);
    });

    it('stores the numbering chosen in Schedule Layout, so other screens show it', () => {
        const s = show(basic(), { layoutSettings: { numberingMode: 'global', startClassNumber: 50 } });
        expect(numbers(syncShowBill(s, associations))).toEqual([50, 51, 52]);
    });
});

describe('arena order', () => {
    const arenas = [{ id: 'a1' }, { id: 'a2' }, { id: 'a3' }];
    const ids = (list) => list.map(a => a.id);

    it('moves to the top, up and down', () => {
        expect(ids(moveArena(arenas, 'a3', 'top'))).toEqual(['a3', 'a1', 'a2']);
        expect(ids(moveArena(arenas, 'a2', 'up'))).toEqual(['a2', 'a1', 'a3']);
        expect(ids(moveArena(arenas, 'a2', 'down'))).toEqual(['a1', 'a3', 'a2']);
        expect(moveArena(arenas, 'a1', 'up')).toBe(arenas);
    });

    it('moves past the arena shown above, skipping ones not used that day', () => {
        expect(ids(moveArena(arenas, 'a3', 'up', ['a1', 'a3']))).toEqual(['a3', 'a1', 'a2']);
    });

    it('reorders the schedule and renumbers in the new order', () => {
        const s = show(basic());
        const next = orderShowBillArenas({ ...s.showBill, days: [{ ...s.showBill.days[0], arenas: [s.showBill.days[0].arenas[0], { id: 'a2', items: [box('z', [], 'Z')] }] }] }, [{ id: 'a2' }, { id: 'a1' }]);
        expect(next.days[0].arenas.map(a => a.id)).toEqual(['a2', 'a1']);
        expect(items(next).map(i => [i.id, i.number])).toEqual([['z', 1], ['b1', 2], ['b2', 3], ['b3', 4]]);
    });
});
