import { describe, it, expect } from 'vitest';
import { updateProjectData } from '@/lib/updateProjectData';

// A tiny stand-in for the projects table.
const fakeClient = (initial, { readError = null } = {}) => {
  const db = { data: initial, writes: 0 };
  db.from = () => ({
    select: () => ({ eq: () => ({ single: async () => ({ data: readError ? null : { project_data: db.data }, error: readError }) }) }),
    update: ({ project_data }) => ({ eq: async () => { db.data = project_data; db.writes += 1; return { error: null }; } }),
  });
  return db;
};

describe('updateProjectData', () => {
  it('keeps what was saved after the page loaded', async () => {
    const db = fakeClient({ results: {} });
    db.data = { ...db.data, bookings: ['booked while the page was open'] };

    await updateProjectData(db, 'p1', (latest) => ({ ...latest, results: { done: true } }));

    expect(db.data).toEqual({ results: { done: true }, bookings: ['booked while the page was open'] });
  });

  it('does not write when the newest copy cannot be read', async () => {
    const db = fakeClient({ a: 1 }, { readError: new Error('offline') });
    await expect(updateProjectData(db, 'p1', () => ({}))).rejects.toThrow('offline');
    expect(db.writes).toBe(0);
  });

  it('runs saves one after another so neither is lost', async () => {
    const db = fakeClient({});
    await Promise.all([
      updateProjectData(db, 'p1', (latest) => ({ ...latest, a: 1 })),
      updateProjectData(db, 'p1', (latest) => ({ ...latest, b: 2 })),
    ]);
    expect(db.data).toEqual({ a: 1, b: 2 });
  });
});
