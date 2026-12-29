import { describe, it, expect } from 'vitest';
import { sortPenaltyRules } from './scoringSheetInfo';

const names = (rules) => sortPenaltyRules(rules).map((r) => r.name);

describe('penalty order', () => {
    const rules = [{ name: 'DQ', kind: 'dq' }, { name: 'Five', kind: 'normal', points: 5 }, { name: 'One', kind: 'normal', points: 1 }];

    it('sorts by points for rules saved before ordering existed', () => {
        expect(names(rules)).toEqual(['One', 'Five', 'DQ']);
    });

    it('keeps the order saved in Scoring Manager', () => {
        expect(names(rules.map((r) => ({ ...r, ordered: true })))).toEqual(['DQ', 'Five', 'One']);
    });
});
