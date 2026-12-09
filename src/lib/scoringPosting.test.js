import { describe, it, expect } from 'vitest';
import { classKeysOf, postState, autoPostPlan, missingLocks } from './scoringPosting';

const row = (key, judge, go = 0) => ({ key, associationId: 'AQHA', disciplineName: 'Reining', divisionName: 'Amateur', goNumber: go, judgeName: judge });

describe('scoring posting', () => {
  const rows = [row('a1', 'test 1'), row('a2', 'test 2'), { ...row('b1', 'test 1'), divisionName: 'Open' }];

  it('groups the judges of one class', () => {
    expect(classKeysOf(rows, rows[0])).toEqual(['a1', 'a2']);
    expect(classKeysOf(rows, rows[2])).toEqual(['b1']);
  });

  it('waits until every judge is done', () => {
    expect(postState(['a1', 'a2'], { a1: { posted_at: null } })).toEqual({ state: 'waiting', done: 1, total: 2 });
  });

  it('is ready when all are done and not posted, posted when all are posted', () => {
    expect(postState(['a1', 'a2'], { a1: {}, a2: {} }).state).toBe('ready');
    expect(postState(['a1', 'a2'], { a1: { posted_at: 'x' }, a2: { posted_at: 'x' } }).state).toBe('posted');
    // one judge re-completed after posting: needs posting again
    expect(postState(['a1', 'a2'], { a1: { posted_at: 'x' }, a2: {} }).state).toBe('ready');
  });

  it('auto-post counts a photo as sent', () => {
    expect(autoPostPlan(['a', 'b'], [{ sheet_key: 'a' }], []).ready).toBe(false);
    const plan = autoPostPlan(['a', 'b'], [{ sheet_key: 'a' }], ['b']);
    expect(plan).toEqual({ ready: true, only: ['a'], alreadyPosted: false });
    expect(autoPostPlan(['a', 'b'], [{ sheet_key: 'a', posted_at: 'x' }], ['b']).alreadyPosted).toBe(true);
    expect(autoPostPlan(['a'], [], ['a'])).toEqual({ ready: true, only: [], alreadyPosted: false });
    expect(autoPostPlan([], [], []).ready).toBe(false);
  });

  it('a photo counts for the Public results label', () => {
    expect(postState(['a1', 'a2'], { a1: { posted_at: 'x' } }).state).toBe('waiting');
    expect(postState(['a1', 'a2'], { a1: { posted_at: 'x' } }, ['a2']).state).toBe('posted');
    expect(postState(['a1', 'a2'], { a1: {} }, ['a2']).state).toBe('ready');
    expect(postState(['a1'], {}, ['a1']).state).toBe('ready');
  });

  it('finds Final judge lines the database does not lock yet', () => {
    expect(missingLocks(['a', 'b', 'a'], new Set(['a']))).toEqual(['b']);
    expect(missingLocks(['a'], new Set(['a']))).toEqual([]);
    expect(missingLocks(['a'], null)).toEqual(['a']);
  });
});
