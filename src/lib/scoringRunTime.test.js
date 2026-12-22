import { describe, it, expect } from 'vitest';
import { runTimePatch, runSeconds, formatDuration, averageRun } from './scoringRunTime';

describe('scoringRunTime', () => {
  it('starts on the first score, not on an empty change', () => {
    expect(runTimePatch({}, { maneuver_scores: [null, null] }, 'T')).toEqual({});
    expect(runTimePatch({}, { maneuver_scores: [null, 1] }, 'T')).toEqual({ started_at: 'T' });
    expect(runTimePatch({}, { penalties: [{}] }, 'T')).toEqual({ started_at: 'T' });
  });
  it('keeps the first start time', () => {
    expect(runTimePatch({ started_at: 'A' }, { maneuver_scores: [1] }, 'T')).toEqual({});
  });
  it('ends on Done and clears on Edit', () => {
    expect(runTimePatch({ started_at: 'A' }, { is_done: true }, 'T')).toEqual({ finished_at: 'T' });
    expect(runTimePatch({ started_at: 'A' }, { is_done: false }, 'T')).toEqual({ finished_at: null });
  });
  it('formats and averages', () => {
    const e = (a, b) => ({ started_at: a, finished_at: b });
    expect(runSeconds(e('2026-01-01T10:00:00Z', '2026-01-01T10:01:15Z'))).toBe(75);
    expect(formatDuration(75)).toBe('1:15');
    expect(formatDuration(3700)).toBe('1:01:40');
    expect(averageRun([e('2026-01-01T10:00:00Z', '2026-01-01T10:01:00Z'), e('2026-01-01T10:00:00Z', '2026-01-01T10:02:00Z'), {}])).toEqual({ avg: 90, count: 2 });
  });
});
