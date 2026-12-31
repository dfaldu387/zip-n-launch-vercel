// A stand-in for the Supabase client on a judge's own page (no login).
//
// It records a query the same way supabase-js does (from().select().eq()...), but instead of
// sending it to the database it sends it to the judge-scoring function together with the
// private link. The function checks the link and replays the query, only for that judge's
// own score sheets. It supports just the calls the score sheet screens use.
import { supabase } from '@/lib/supabaseClient';

const run = async (token, query) => {
  const { data, error } = await supabase.functions.invoke('judge-scoring', { body: { action: 'query', token, query } });
  if (error) {
    let msg = 'Something went wrong. Please try again.';
    try { const body = await error.context?.json?.(); if (body?.error) msg = body.error; } catch { /* keep the generic message */ }
    return { data: null, count: null, error: { message: msg } };
  }
  if (data?.error) return { data: null, count: null, error: { message: data.error } };
  return { data: data?.data ?? null, count: data?.count ?? null, error: null };
};

class JudgeQuery {
  constructor(token, table) {
    this.token = token;
    this.q = { table, op: 'select', cols: '*', count: null, head: false, filters: [], order: [], limit: null, mode: null, payload: null, onConflict: null, returning: false };
  }

  select(cols = '*', opts = {}) {
    if (this.q.op === 'select') { this.q.cols = cols; this.q.count = opts.count || null; this.q.head = !!opts.head; } else { this.q.returning = true; this.q.cols = cols; }
    return this;
  }

  insert(payload) { this.q.op = 'insert'; this.q.payload = payload; return this; }
  update(payload) { this.q.op = 'update'; this.q.payload = payload; return this; }
  upsert(payload, opts = {}) { this.q.op = 'upsert'; this.q.payload = payload; this.q.onConflict = opts.onConflict || null; return this; }
  delete() { this.q.op = 'delete'; return this; }

  eq(col, val) { this.q.filters.push({ type: 'eq', col, val }); return this; }
  in(col, val) { this.q.filters.push({ type: 'in', col, val }); return this; }
  ilike(col, val) { this.q.filters.push({ type: 'ilike', col, val }); return this; }
  order(col, opts = {}) { this.q.order.push({ col, ascending: opts.ascending !== false }); return this; }
  limit(n) { this.q.limit = n; return this; }
  single() { this.q.mode = 'single'; return this; }
  maybeSingle() { this.q.mode = 'maybe'; return this; }

  then(onFulfilled, onRejected) { return run(this.token, this.q).then(onFulfilled, onRejected); }
}

/** `homePath` is where "back to the class list" goes on the judge's page. */
export const createJudgeDb = (token, homePath) => ({
  from: (table) => new JudgeQuery(token, table),
  rpc: async () => ({ data: null, error: { message: 'Not available on the judge page.' } }),
  // Maneuver number of a custom class (the whole class, so the server does it). No config = just read.
  maneuvers: async (sheetKey, config) => {
    const { data, error } = await supabase.functions.invoke('judge-scoring', { body: { action: 'maneuvers', token, sheetKey, config } });
    if (error || data?.error) return { data: null, error: { message: data?.error || 'Could not reach the server.' } };
    return { data, error: null };
  },
  homePath,
});
