import { describe, it, expect } from 'vitest';
import { buildShowExtraScoringClasses } from './scoringClasses';
import { orderBySchedule } from './resultsFromScoring';
import { judgeLinesByClass } from './resultsJudges';
import { classKeysOf } from './scoringPosting';
import { pickDisciplines } from './scoringRulesLookup';

const disc = (id, sub) => ({
    id, name: 'Western Pleasure', discipline_group: 'additional', association_id: 'AHA',
    sub_association_type: sub, divisionOrder: ['AHA-Open'],
});
const box = (id, classes, number) => ({ id, type: 'classBox', classes, number });
const show = (disciplines, items = []) => ({
    associationJudges: { AHA: { judges: [{ name: 'Brian' }] } },
    disciplines,
    showBill: { days: [{ id: 'd', date: '2027-02-14', arenas: [{ id: 'a', name: 'A', items }] }] },
});

describe('Pure Bred and Half-Bred classes with the same name', () => {
    // Half-Bred listed first on purpose: the order of the classes must not decide the keys.
    const both = show([disc('half1', 'half-bred'), disc('pure1', 'pure-bred')], [
        box('boxPure', ['pure1::AHA-Open'], 1), box('boxHalf', ['half1::AHA-Open'], 2),
    ]);
    const rows = orderBySchedule(both, buildShowExtraScoringClasses(both));
    const [pure, half] = rows;

    it('gives each its own sheet, Pure Bred keeping the old key', () => {
        expect(pure.key).toBe('AHA-Western Pleasure-Open-Brian');
        expect(half.key).toBe('AHA-Western Pleasure-Open-~half-bred~Brian');
        expect([pure.subLabel, half.subLabel]).toEqual(['Pure-Bred', 'Half-Bred']);
    });

    it('gives each its own class number, judges and posting', () => {
        expect(rows.map((r) => [r.subType, r.classNumber, r.scheduleItemId])).toEqual([
            ['pure-bred', 1, 'boxPure'], ['half-bred', 2, 'boxHalf'],
        ]);
        expect(Object.values(judgeLinesByClass(rows)).map((l) => l.map((x) => x.title))).toEqual([['Judge A – Brian'], ['Judge A – Brian']]);
        expect(classKeysOf(rows, half)).toEqual([half.key]);
    });

    it('does not borrow the other class box when one is not scheduled', () => {
        const oneBox = show(both.disciplines, [box('boxPure', ['pure1::AHA-Open'], 1)]);
        const found = orderBySchedule(oneBox, buildShowExtraScoringClasses(oneBox));
        expect(found.find((r) => r.subType === 'half-bred').scheduleItemId).toBeNull();
    });

    it('leaves a show with one sub-type as before', () => {
        const [row] = buildShowExtraScoringClasses(show([disc('half1', 'half-bred')]));
        expect(row.key).toBe('AHA-Western Pleasure-Open-Brian');
        expect(row.subLabel).toBe('');
    });

    it('takes scoring rules of the same sub-type only', () => {
        const library = [{ id: 'h', sub_association_type: 'half-bred' }, { id: 'p', sub_association_type: 'pure-bred' }];
        expect(pickDisciplines(library, 'half-bred').map((d) => d.id)).toEqual(['h']);
        expect(pickDisciplines(library, null).map((d) => d.id)).toEqual(['p', 'h']);
    });
});

describe('Go 2 of a timed or additional class', () => {
    const twoGo = {
        ...disc('pure1', 'pure-bred'),
        divisionGos: { 'AHA-Open': { hasGo2: true, go1Date: '2027-02-14', go2Date: '2027-02-16' } },
    };
    // The second go is placed on the schedule first, to prove the order does not matter.
    const data = show([twoGo], [box('boxGo2', ['pure1::AHA-Open::go2'], 1), box('boxGo1', ['pure1::AHA-Open'], 2)]);
    const rows = orderBySchedule(data, buildShowExtraScoringClasses(data));

    it('gets its own sheet, date and class number; Go 1 keeps the old key', () => {
        expect(rows.map((r) => [r.goNumber, r.key, r.date, r.scheduleItemId])).toEqual([
            [2, 'AHA-Western Pleasure-Open-go2-Brian', '2027-02-16', 'boxGo2'],
            [1, 'AHA-Western Pleasure-Open-Brian', '2027-02-14', 'boxGo1'],
        ]);
    });

    it('still finds a box made with "Add Second Go"', () => {
        const old = show([twoGo], [
            box('boxGo1', ['pure1::AHA-Open'], 1),
            { ...box('boxSecond', ['pure1::AHA-Open'], 2), isSecondGo: true },
        ]);
        const found = orderBySchedule(old, buildShowExtraScoringClasses(old));
        expect(found.map((r) => [r.goNumber, r.scheduleItemId])).toEqual([[1, 'boxGo1'], [2, 'boxSecond']]);
    });

    it('has no class number while the second go is not on the schedule', () => {
        const oneBox = show([twoGo], [box('boxGo1', ['pure1::AHA-Open'], 1)]);
        const found = orderBySchedule(oneBox, buildShowExtraScoringClasses(oneBox));
        expect(found.find((r) => r.goNumber === 2).scheduleItemId).toBeNull();
    });
});
