import { describe, it, expect } from 'vitest';
import { buildScoringClasses, buildShowExtraScoringClasses, markTiebreakers } from './scoringClasses';
import { addJudgeToShow, isAddJudgeLocked } from './scoringAddJudge';

const show = (over = {}) => ({
    startDate: '2026-11-05',
    associations: { AQHA: true },
    associationJudges: { AQHA: { judges: [{ name: 'Sara Simons' }] } },
    patternSelections: { 'd1': { g1: { patternId: 1 } } },
    disciplines: [{
        id: 'd1',
        name: 'Horsemanship',
        association_id: 'AQHA',
        divisionDates: { amateur: '2026-11-07' },
        patternGroups: [{ divisions: [{ id: 'amateur', name: 'Amateur' }] }],
    }],
    ...over,
});

describe('buildScoringClasses', () => {
    it('makes one row for one class and one judge', () => {
        const rows = buildScoringClasses(show());
        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({
            disciplineName: 'Horsemanship',
            divisionName: 'Amateur',
            judgeName: 'Sara Simons',
            associationId: 'AQHA',
            date: '2026-11-07',
        });
    });

    it('makes one row per judge', () => {
        const rows = buildScoringClasses(show({
            associationJudges: { AQHA: { judges: [{ name: 'Sara Simons' }, { name: 'Mo Holmes' }] } },
        }));
        expect(rows.map((r) => r.judgeName).sort()).toEqual(['Mo Holmes', 'Sara Simons']);
        expect(new Set(rows.map((r) => r.key)).size).toBe(2);
    });

    it('makes separate rows for Go 1 and Go 2', () => {
        const rows = buildScoringClasses(show({
            disciplines: [{
                id: 'd1', name: 'Horsemanship', association_id: 'AQHA',
                divisionGos: { amateur: { go1Date: '2026-11-05', go2Date: '2026-11-07' } },
                patternGroups: [
                    { divisions: [{ id: 'amateur-go1', baseId: 'amateur', name: 'Amateur', goNumber: 1 }] },
                    { divisions: [{ id: 'amateur-go2', baseId: 'amateur', name: 'Amateur', goNumber: 2 }] },
                ],
            }],
        }));
        expect(rows).toHaveLength(2);
        expect(rows.map((r) => [r.goNumber, r.date])).toEqual([[1, '2026-11-05'], [2, '2026-11-07']]);
    });

    it('skips a discipline with no pattern and no score sheet', () => {
        expect(buildScoringClasses(show({ patternSelections: {} }))).toHaveLength(0);
    });

    it('uses the show start date when a division has no date', () => {
        const rows = buildScoringClasses(show({
            disciplines: [{
                id: 'd1', name: 'Horsemanship', association_id: 'AQHA',
                patternGroups: [{ divisions: [{ id: 'amateur', name: 'Amateur' }] }],
            }],
        }));
        expect(rows[0].date).toBe('2026-11-05');
    });

    it('keeps an AQHA-only division out of the APHA rows of a dual show', () => {
        const rows = buildScoringClasses(show({
            associations: { AQHA: true, APHA: true },
            associationJudges: {
                AQHA: { judges: [{ name: 'Sara Simons' }] },
                APHA: { judges: [{ name: 'Mo Holmes' }] },
            },
            disciplines: [{
                id: 'd1', name: 'Horsemanship',
                patternGroups: [{ divisions: [{ id: 'a', name: 'Amateur' }] }],
            }],
        }));
        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({ associationId: 'AQHA', judgeName: 'Sara Simons' });
    });

    it('returns an empty list for an empty show', () => {
        expect(buildScoringClasses({})).toEqual([]);
        expect(buildScoringClasses(null)).toEqual([]);
    });
});

describe('judges picked per class', () => {
    const data = (scoringJudges) => ({
        associationJudges: { AHA: { judges: [{ name: 'Brian' }, { name: 'Jody' }, { name: 'Sam' }] } },
        disciplines: [{
            id: 'w1', name: 'Western Pleasure', discipline_group: 'additional',
            association_id: 'AHA', divisionOrder: ['AHA-Junior Horse', 'AHA-Open'],
        }],
        scoringJudges,
    });
    const key = 'AHA-Western Pleasure-Junior Horse-';
    const of = (rows) => rows.filter((r) => r.classKey === key).map((r) => r.judgeName);

    it('uses the picked judges in their order and leaves other classes alone', () => {
        const rows = buildShowExtraScoringClasses(data({ [key]: ['Sam', 'Brian'] }));
        expect(of(rows)).toEqual(['Sam', 'Brian']);
        expect(rows).toHaveLength(5);
    });

    it('keeps a judge who already scored the class', () => {
        const rows = buildShowExtraScoringClasses(data({ [key]: ['Sam'] }), { scoredKeys: new Set([`${key}Jody`]) });
        expect(of(rows)).toEqual(['Sam', 'Jody']);
    });

    it('goes back to the automatic list when the picked judges no longer exist', () => {
        expect(of(buildShowExtraScoringClasses(data({ [key]: ['Gone'] })))).toEqual(['Brian', 'Jody', 'Sam']);
    });

    it('applies the picks to pattern book classes too', () => {
        const book = show({ associationJudges: { AQHA: { judges: [{ name: 'Sara Simons' }, { name: 'Mo Holmes' }] } } });
        const rows = buildScoringClasses(book, { showData: { scoringJudges: { 'AQHA-Horsemanship-Amateur-': ['Mo Holmes'] } } });
        expect(rows.map((r) => r.judgeName)).toEqual(['Mo Holmes']);
    });
});

describe('same judges for all classes (judge bar)', () => {
    const data = (over = {}) => ({
        associationJudges: { AHA: { judges: [{ name: 'Brian' }, { name: 'Jody' }, { name: 'Sam' }] } },
        disciplines: [{
            id: 'w1', name: 'Western Pleasure', discipline_group: 'additional',
            association_id: 'AHA', divisionOrder: ['AHA-Junior Horse', 'AHA-Open'],
        }],
        scoringJudgeDefault: { count: 2, mode: 'same', judges: ['Jody', 'Brian'], tiebreaker: 'Jody' },
        ...over,
    });
    const junior = 'AHA-Western Pleasure-Junior Horse-';
    const names = (rows, key) => rows.filter((r) => r.classKey === key).map((r) => r.judgeName);

    it('puts the judges on every class, in order, with the tiebreaker', () => {
        const rows = markTiebreakers(buildShowExtraScoringClasses(data()), data());
        expect(rows.map((r) => r.judgeName)).toEqual(['Jody', 'Brian', 'Jody', 'Brian']);
        expect(rows.map((r) => !!r.isTiebreaker)).toEqual([true, false, true, false]);
    });

    it('leaves a class set by hand as it is', () => {
        const show = data({ scoringJudges: { [junior]: ['Sam'] } });
        const rows = markTiebreakers(buildShowExtraScoringClasses(show), show);
        expect(names(rows, junior)).toEqual(['Sam']);
        expect(rows).toHaveLength(3);
        expect(rows.find((r) => r.classKey === junior).isTiebreaker).toBeUndefined();
    });

    it('keeps a sheet that was scored before any judge was named', () => {
        const rows = buildShowExtraScoringClasses(data(), { scoredKeys: new Set([junior]) });
        expect(names(rows, junior)).toEqual(['Jody', 'Brian', '']);
    });

    it('changes nothing for "different judges per class"', () => {
        const rows = buildShowExtraScoringClasses(data({ scoringJudgeDefault: { count: 2, mode: 'unique', judges: [] } }));
        expect(names(rows, junior)).toEqual(['Brian', 'Jody', 'Sam']);
    });
});

describe('tiebreaker judge', () => {
    it('flags only that judge on that class', () => {
        const rows = [
            { classKey: 'a-', judgeName: 'Brian' }, { classKey: 'a-', judgeName: 'Jody' },
            { classKey: 'b-', judgeName: 'Brian' },
        ];
        const marked = markTiebreakers(rows, { scoringJudges: { 'a-': ['Brian', 'Jody'] }, scoringTiebreakers: { 'a-': 'Brian' } });
        expect(marked.map((r) => !!r.isTiebreaker)).toEqual([true, false, false]);
    });
});

describe('judge added in the Scoring Portal', () => {
    const data = (over = {}) => ({
        associations: { AHA: true },
        disciplines: [{
            id: 'w1', name: 'Western Pleasure', discipline_group: 'additional',
            association_id: 'AHA', divisionOrder: ['AHA-Junior Horse'],
        }],
        ...over,
    });
    const names = (rows) => rows.map((r) => r.judgeName);
    const person = { name: 'Dana', email: 'dana@example.com', assoc: 'AHA' };

    it('is allowed on a locked show, not on a locked budget', () => {
        expect(isAddJudgeLocked({ isShowLocked: true })).toBe(false);
        expect(isAddJudgeLocked({ isShowLocked: true, moduleStatuses: { budgeting: 'locked' } })).toBe(true);
    });

    it('is saved in Officials with contact details', () => {
        const { data: next } = addJudgeToShow(data(), person, 'id1');
        expect(next.showDetails.officials.AHA.JUDGE[0]).toMatchObject({
            id: 'id1', role_id: 'JUDGE', name: 'Dana', email: 'dana@example.com', addedInScoring: true,
        });
    });

    it('gets sheets next to the judges the show already has', () => {
        const show = data({ associationJudges: { AHA: { judges: [{ name: 'Sam' }] } } });
        const { data: next } = addJudgeToShow(show, person, 'id1');
        expect(names(buildShowExtraScoringClasses(next))).toEqual(['Sam', 'Dana']);
    });

    it('does not add the same person twice', () => {
        const { data: once } = addJudgeToShow(data(), person, 'id1');
        const { data: twice } = addJudgeToShow(once, { ...person, name: 'dana' }, 'id2');
        expect(twice.showDetails.officials.AHA.JUDGE).toHaveLength(1);
        expect(twice.showDetails.officials.AHA.JUDGE[0].name).toBe('Dana');
    });

    it('keeps a scored no-judge sheet and adds the new one', () => {
        const [blank] = buildShowExtraScoringClasses(data());
        const { data: next } = addJudgeToShow(data(), person, 'id1');
        const rows = buildShowExtraScoringClasses(next, { scoredKeys: new Set([blank.key]) });
        expect(names(rows)).toEqual(['', 'Dana']);
    });
});

describe('judges from Officials & Staff (Employee Budgeting)', () => {
    const staff = (...names) => ({ showDetails: { officials: { AHA: { JUDGE: names.map((name) => ({ name })) } } } });
    const pleasure = (over = {}) => ({
        disciplines: [{
            id: 'w1', name: 'Western Pleasure', discipline_group: 'additional',
            association_id: 'AHA', divisionOrder: ['AHA-Junior Horse'],
        }],
        ...over,
    });
    const names = (rows) => rows.map((r) => r.judgeName);

    it('gives a show with no other judge the budgeting judges', () => {
        expect(names(buildShowExtraScoringClasses(pleasure(staff('Brian', 'Jody'))))).toEqual(['Brian', 'Jody']);
    });

    it('keeps the judges a show already names', () => {
        const show = pleasure({ ...staff('Brian'), associationJudges: { AHA: { judges: [{ name: 'Sam' }] } } });
        expect(names(buildShowExtraScoringClasses(show))).toEqual(['Sam']);
    });

    it('reads the show judges for a pattern book that names none', () => {
        const book = show({ associationJudges: {} });
        expect(names(buildScoringClasses(book, { showData: staff('Brian') }))).toEqual(['Brian']);
    });

    it('keeps the no-judge sheet of a class that was already scored', () => {
        const data = pleasure(staff('Brian'));
        const [blank] = buildShowExtraScoringClasses(pleasure());
        expect(blank.judgeName).toBe('');
        const rows = buildShowExtraScoringClasses(data, { scoredKeys: new Set([blank.key]) });
        expect(rows.map((r) => r.key)).toEqual([blank.key]);
    });
});
