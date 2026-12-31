import { describe, it, expect, vi } from 'vitest';
import { latestConfig, loadClassManeuvers, saveClassManeuvers } from './classManeuvers';

const fakeDb = ({ settings = [], entries = [] }) => {
  const upsert = vi.fn(async () => ({ error: null }));
  const query = (data) => {
    const q = { select: () => q, eq: () => q, in: () => q, limit: () => q, upsert, then: (ok) => Promise.resolve({ data, error: null }).then(ok) };
    return q;
  };
  return { upsert, from: (t) => query(t === 'scoring_entries' ? entries : settings) };
};
const base = { showId: 's', sheetKey: 'c-A', classKeys: ['c-A', 'c-B'] };

describe('class maneuvers', () => {
  it('takes the newest setting of the class', () => {
    expect(latestConfig([
      { custom_maneuvers: null, updated_at: '2026-03-01' },
      { custom_maneuvers: { off: [9] }, updated_at: '2026-01-01' },
      { custom_maneuvers: { off: [8] }, updated_at: '2026-02-01' },
    ])).toEqual({ off: [8] });
    expect(latestConfig([])).toBeNull();
  });

  it('is open with no back number and saves for every judge', async () => {
    const db = fakeDb({});
    expect((await loadClassManeuvers({ db, ...base })).locked).toBe(false);
    expect(await saveClassManeuvers({ db, ...base, config: { off: [12] } })).toEqual({ locked: false, error: null });
    expect(db.upsert.mock.calls[0][0].map((r) => r.sheet_key)).toEqual(['c-A', 'c-B']);
  });

  it('locks once a back number is added, before any score', async () => {
    const db = fakeDb({ entries: [{ id: 1 }] });
    expect((await loadClassManeuvers({ db, ...base })).locked).toBe(true);
    expect((await saveClassManeuvers({ db, ...base, config: { off: [12] } })).locked).toBe(true);
    expect(db.upsert).not.toHaveBeenCalled();
  });

  it('uses the judge call on the judge page', async () => {
    const judge = vi.fn(async () => ({ data: { config: { off: [1] }, locked: false, saved: true }, error: null }));
    expect(await loadClassManeuvers({ judge, ...base })).toEqual({ config: { off: [1] }, locked: false, error: null });
    expect(await saveClassManeuvers({ judge, ...base, config: { off: [2] } })).toEqual({ locked: false, error: null });
  });
});
