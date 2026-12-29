import { describe, it, expect } from 'vitest';
import { getBoxTag, getBoxTitle, getClassName, getClassTag, lineParts } from './scheduleLines';
import { getAllClassItems } from './showBillUtils';

const associations = [{ id: 'AHA', abbreviation: 'AHA', sub_association_info: { types: [{ id: 'pure', name: 'Pure Bred Arabian' }] } }];
const formData = {
    goNaming: 'prelim-finals',
    disciplines: [{
        id: 'd1', name: 'Trail – Western', association_id: 'AHA', sub_association_type: 'pure',
        divisionOrder: ['AHA-Amateur - (ATR)'],
        divisionGos: { 'AHA-Amateur - (ATR)': { hasGo2: true } },
    }],
};
const all = getAllClassItems(formData);
const prelim = all[0];
const off = (...names) => lineParts(Object.fromEntries(names.map((n) => [n, false])));
const box = { type: 'classBox', title: prelim.name, classes: [prelim.id] };

describe('parts of a class line', () => {
    it('prints everything by default', () => {
        expect(getClassName(prelim)).toBe('Trail – Western Amateur - (ATR) (Prelims)');
        expect(getClassTag(prelim, associations)).toBe('AHA Pure Bred Arabian');
    });

    it('hides each name part on its own', () => {
        expect(getClassName(prelim, off('showDiscipline'))).toBe('Amateur - (ATR) (Prelims)');
        expect(getClassName(prelim, off('showDivision'))).toBe('Trail – Western (ATR) (Prelims)');
        expect(getClassName(prelim, off('showDivisionLevel'))).toBe('Trail – Western Amateur (Prelims)');
        expect(getClassName(prelim, off('showGo'))).toBe('Trail – Western Amateur - (ATR)');
    });

    it('switches the association and the sub-category separately', () => {
        expect(getClassTag(prelim, associations, off('showSubCategory'))).toBe('AHA');
        expect(getClassTag(prelim, associations, lineParts({ showAssociations: false, showSubCategory: true }))).toBe('Pure Bred Arabian');
        expect(getBoxTag(box, all, associations, off('showAssociations', 'showSubCategory'))).toBe('');
    });

    it('keeps the old "badges off" shows without any tag', () => {
        expect(getClassTag(prelim, associations, off('showAssociations'))).toBe('');
    });

    it('leaves typed and renamed lines alone', () => {
        expect(getBoxTitle(box, all, off('showDiscipline'))).toBe('Amateur - (ATR) (Prelims)');
        expect(getBoxTitle({ ...box, title: 'My class', noTag: true }, all, off('showDiscipline'))).toBe('My class');
        expect(getBoxTitle({ ...box, customTitle: true }, all, off('showDiscipline'))).toBe(prelim.name);
        expect(getBoxTitle({ ...box, title: 'Renamed' }, all, off('showDiscipline'))).toBe('Renamed');
    });

    it('never prints an empty name', () => {
        expect(getClassName(prelim, off('showDiscipline', 'showDivision', 'showDivisionLevel', 'showGo'))).toBe(prelim.name);
    });
});
