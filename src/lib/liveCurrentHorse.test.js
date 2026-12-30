import { describe, it, expect } from 'vitest';
import { currentHorse } from './liveCurrentHorse';

const row = (back, at, over = {}) => ({ sheet_key: 'A', back_number: back, updated_at: at, maneuver_scores: [1], penalties: [], ...over });

describe('currentHorse', () => {
  it('is the horse changed most recently, for this judge only', () => {
    const list = [row('1', '2026-01-01T10:00:00Z'), row('2', '2026-01-01T10:05:00Z'), row('3', '2026-01-01T10:09:00Z', { sheet_key: 'B' })];
    expect(currentHorse(list, 'A').back_number).toBe('2');
  });

  it('ignores a horse that is only on the list', () => {
    const list = [row('1', '2026-01-01T10:00:00Z'), row('2', '2026-01-01T10:05:00Z', { maneuver_scores: [null] })];
    expect(currentHorse(list, 'A').back_number).toBe('1');
  });

  it('counts a penalty, a time or No Time as scoring', () => {
    const empty = { maneuver_scores: [] };
    expect(currentHorse([row('4', 'x', { ...empty, penalties: [{}] })], 'A').back_number).toBe('4');
    expect(currentHorse([row('5', 'x', { ...empty, time_seconds: 12.5 })], 'A').back_number).toBe('5');
    expect(currentHorse([row('6', 'x', { ...empty, no_time: true })], 'A').back_number).toBe('6');
  });

  it('is null before anything is scored', () => {
    expect(currentHorse([], 'A')).toBeNull();
  });
});
