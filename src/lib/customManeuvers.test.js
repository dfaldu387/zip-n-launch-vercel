import { describe, it, expect } from 'vitest';
import { customColumns, hasScoring } from './customManeuvers';

describe('customColumns', () => {
  it('is 1-12 by default', () => {
    expect(customColumns(null)).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12']);
  });
  it('keeps each number when others are hidden, and adds wording', () => {
    const cols = customColumns({ labels: ['', '', '', 'Walk to cone'], off: [3, 9, 10, 11, 12] });
    expect(cols).toEqual(['1', '2', '4. Walk to cone', '5', '6', '7', '8']);
  });
});

describe('hasScoring', () => {
  it('ignores horses that are only listed', () => {
    expect(hasScoring([{ maneuver_scores: [null], penalties: [] }])).toBe(false);
    expect(hasScoring([{ maneuver_scores: [0] }])).toBe(true);
    expect(hasScoring([{ penalties: [{ name: 'x' }] }])).toBe(true);
  });
});
