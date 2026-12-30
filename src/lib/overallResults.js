// Overall class results from several judges. Pure helpers, tested in overallResults.test.js.
// It only READS each judge's saved results; a judge's scores are never changed.

export const OVERALL_METHODS = {
  sum: 'Add all scores',
  average: 'Average score',
  drop: 'Drop high and low',
  points: 'Points for place',
};

// 1st = 10 ... 10th = 1, anything lower = 0.
export const DEFAULT_POINTS = [10, 9, 8, 7, 6, 5, 4, 3, 2, 1];

/** "10, 9, 8" -> [10, 9, 8]. null when something is not a number. */
export const parsePoints = (text) => {
  const parts = String(text ?? '').split(',').map((p) => p.trim()).filter(Boolean);
  const points = parts.map(Number);
  return parts.length && points.every(Number.isFinite) ? points : null;
};

const round = (n) => Math.round(n * 10000) / 10000; // removes 0.1 + 0.2 noise
const backKey = (v) => String(v ?? '').trim().toLowerCase();
const isTime = (x) => x.status === 'timed' || x.status === 'no_time';

/** Why a method cannot be used for these judges, or '' when it can. */
export const methodProblem = (judges, method) => {
  const all = (judges || []).flatMap((j) => j.results || []);
  if (method === 'points') return '';
  if (all.some(isTime)) return 'This is a timed class. Only "Points for place" works for it now.';
  if (all.length > 0 && all.every((x) => x.status === 'ok' && (x.total === null || x.total === undefined))) {
    return 'The judges sent placings only, with no scores. Use "Points for place".';
  }
  if (method === 'drop' && (judges || []).length < 3) return '"Drop high and low" needs at least 3 judges.';
  return '';
};

// The number one judge gives this horse under the method; null = no number yet.
const valueOf = (x, method, points) => {
  if (method === 'points') return x.placing ? points[x.placing - 1] ?? 0 : 0;
  if (x.status === 'zero') return 0;
  return x.total === null || x.total === undefined || x.total === '' ? null : Number(x.total);
};

/**
 * judges: [{ key, results }] in A, B, C order; results = the saved list of one judge, or null.
 * options: { method, points, dropRest: 'sum' | 'average' }
 *
 * Returns rows [{ backNumber, cells, total, placing, state, note }], ranked horses first.
 *   state 'ranked'  - every judge has a number; highest total wins, equal totals share a place
 *         'pending' - a judge has not sent this horse yet (never counted as zero)
 *         'review'  - a judge disqualified the horse; no place is given automatically
 * cells[i] matches judges[i]: null, or { value, placing, status, dropped }.
 */
export const buildOverallResults = (judges, { method = 'sum', points = DEFAULT_POINTS, dropRest = 'sum' } = {}) => {
  const list = judges || [];
  if (methodProblem(list, method)) return [];

  const horses = new Map();
  list.forEach((judge, i) => {
    (judge.results || []).forEach((x) => {
      const key = backKey(x.back_number);
      if (!key) return;
      if (!horses.has(key)) horses.set(key, { backNumber: String(x.back_number).trim(), cells: list.map(() => null) });
      horses.get(key).cells[i] = {
        value: x.status === 'dq' ? null : valueOf(x, method, points),
        placing: x.placing ?? null,
        status: x.status || 'ok',
        dropped: false,
      };
    });
  });

  const rows = [...horses.values()].map((h) => {
    const row = { ...h, total: null, placing: null, state: 'ranked', note: '' };
    if (h.cells.some((c) => c?.status === 'dq')) return { ...row, state: 'review', note: 'DQ by a judge' };
    const have = h.cells.filter((c) => c && c.value !== null);
    if (have.length < list.length) return { ...row, state: 'pending', note: `Pending: ${have.length} of ${list.length}` };

    let used = have;
    if (method === 'drop') {
      const low = [...have].sort((a, b) => a.value - b.value);
      low[0].dropped = true;
      low[low.length - 1].dropped = true;
      used = have.filter((c) => !c.dropped);
    }
    const sum = used.reduce((a, c) => a + c.value, 0);
    const average = method === 'average' || (method === 'drop' && dropRest === 'average');
    return { ...row, total: round(average ? sum / used.length : sum) };
  });

  const byBack = (a, b) => a.backNumber.localeCompare(b.backNumber, undefined, { numeric: true });
  const ranked = rows.filter((r) => r.state === 'ranked').sort((a, b) => b.total - a.total || byBack(a, b));
  ranked.forEach((r, i) => { r.placing = i > 0 && ranked[i - 1].total === r.total ? ranked[i - 1].placing : i + 1; });
  const rest = (state) => rows.filter((r) => r.state === state).sort(byBack);
  return [...ranked, ...rest('review'), ...rest('pending')];
};
