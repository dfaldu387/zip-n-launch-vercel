import { describe, it, expect } from 'vitest';
import { toLibraryPatternId, patternSelectionStatus } from './patternEntryStatus';

describe('toLibraryPatternId', () => {
  it('reads saved numbers', () => {
    expect(toLibraryPatternId(12)).toBe(12);
    expect(toLibraryPatternId('12')).toBe(12);
    expect(toLibraryPatternId('pattern-2-1767684438175')).toBe(2);
  });
  it('never makes a number out of an original or custom id, or nothing', () => {
    expect(toLibraryPatternId('op:3f2a-44')).toBeNull();
    expect(toLibraryPatternId('custom-3')).toBeNull();
    expect(toLibraryPatternId(undefined)).toBeNull();
    expect(toLibraryPatternId(null)).toBeNull();
  });
});

describe('patternSelectionStatus', () => {
  it('tells assigned, uploaded and waiting classes apart', () => {
    expect(patternSelectionStatus(7)).toBe('assigned');
    expect(patternSelectionStatus({ patternId: 'op:abc' })).toBe('assigned');
    expect(patternSelectionStatus({ type: 'customRequest' })).toBe('custom_awaiting');
    expect(patternSelectionStatus({ type: 'customRequest', uploadedFileUrl: 'x.pdf' })).toBe('uploaded');
    expect(patternSelectionStatus({ type: 'judgeAssigned' })).toBe('judge_awaiting');
    expect(patternSelectionStatus({ patternId: null, maneuversRange: ['1-8'] })).toBe('not_assigned');
    expect(patternSelectionStatus({})).toBe('not_assigned');
  });
});
